#!/usr/bin/env python3
"""Assemble SolovBrowser iOS 1.0.0 rootless .deb (Dopamine, /var/jb).

Signing follows the SolovAiAuto-proven recipe: ldid-format DER entitlements
(SET of sorted entries, boolean 0x01), 4096 page size, SHA-256 code directory,
platform-application + no-container entitlements.
"""
import hashlib, plistlib, shutil, struct, subprocess, pathlib

ROOT = pathlib.Path(__file__).parent
PKG = ROOT / "pkg"
APP = PKG / "var" / "jb" / "Applications" / "SolovBrowser.app"
IDENT = b"com.solov.solovbrowser"
VERSION = "1.2.2"

ENTITLEMENTS = b"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>platform-application</key>
\t<true/>
\t<key>com.apple.private.security.no-container</key>
\t<true/>
\t<key>com.apple.private.security.container-required</key>
\t<false/>
\t<key>com.apple.private.security.no-sandbox</key>
\t<true/>
\t<key>keychain-access-groups</key>
\t<array>
\t\t<string>com.solov.solovbrowser</string>
\t</array>
</dict>
</plist>
"""


def _der_len(n):
    if n < 128:
        return bytes([n])
    b = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(b)]) + b

def _der(tag, content):
    return bytes([tag]) + _der_len(len(content)) + content

def _der_value(v):
    if isinstance(v, bool):
        return _der(0x01, b"\x01" if v else b"\x00")
    if isinstance(v, str):
        return _der(0x0C, v.encode())
    if isinstance(v, list):
        return _der(0x30, b"".join(_der_value(x) for x in v))
    raise TypeError(v)

def der_entitlements_blob():
    items = [
        ("platform-application", True),
        ("com.apple.private.security.no-container", True),
        ("com.apple.private.security.container-required", False),
        ("com.apple.private.security.no-sandbox", True),
        ("keychain-access-groups", ["com.solov.solovbrowser"]),
    ]
    entries = sorted(_der(0x30, _der(0x0C, k.encode()) + _der_value(v)) for k, v in items)
    der = _der(0x31, b"".join(entries))
    return struct.pack(">II", 0xFADE7172, 8 + len(der)) + der


def sign(data: bytearray) -> bytes:
    ncmds = struct.unpack_from("<I", data, 16)[0]
    off = 32
    sig_off = sig_size = None
    linkedit_off = text_filesize = None
    sig_cmd_pos = linkedit_cmd_pos = None
    for _ in range(ncmds):
        cmd, size = struct.unpack_from("<II", data, off)
        if cmd == 0x1D:
            sig_off, sig_size = struct.unpack_from("<II", data, off + 8)
            sig_cmd_pos = off
        elif cmd == 0x19:
            seg = data[off + 8:off + 24].split(b"\0")[0]
            filesize = struct.unpack_from("<Q", data, off + 48)[0]
            if seg == b"__LINKEDIT":
                linkedit_off = struct.unpack_from("<Q", data, off + 40)[0]
                linkedit_cmd_pos = off
            elif seg == b"__TEXT":
                text_filesize = filesize
        off += size
    assert sig_off and linkedit_cmd_pos is not None
    code_limit = sig_off
    page = 4096
    n_code = (code_limit + page - 1) // page
    n_special = 7
    ent = struct.pack(">II", 0xFADE7171, 8 + len(ENTITLEMENTS)) + ENTITLEMENTS
    der = der_entitlements_blob()

    header_size = 88
    ident_off = header_size
    hash_off = ident_off + len(IDENT) + 1 + n_special * 32
    cd_len = hash_off + n_code * 32

    super_len = 12 + 3 * 8 + cd_len + len(ent) + len(der)
    struct.pack_into("<I", data, sig_cmd_pos + 12, super_len)
    old_linkedit_filesize = struct.unpack_from("<Q", data, linkedit_cmd_pos + 48)[0]
    old_linkedit_vmsize = struct.unpack_from("<Q", data, linkedit_cmd_pos + 32)[0]
    delta = (code_limit + super_len) - (linkedit_off + old_linkedit_filesize)
    struct.pack_into("<Q", data, linkedit_cmd_pos + 48, old_linkedit_filesize + delta)
    struct.pack_into("<Q", data, linkedit_cmd_pos + 32, old_linkedit_vmsize + delta)

    special = {1: b"\0" * 32, 2: b"\0" * 32, 3: b"\0" * 32, 4: b"\0" * 32,
               5: hashlib.sha256(ent).digest(), 6: b"\0" * 32,
               7: hashlib.sha256(der).digest()}
    cd = bytearray(cd_len)
    struct.pack_into(">IIIIIIIII", cd, 0, 0xFADE0C02, cd_len, 0x20400, 0,
                     hash_off, ident_off, n_special, n_code, code_limit)
    cd[36] = 32
    cd[37] = 2
    cd[38] = 0
    cd[39] = 12
    struct.pack_into(">QQQQ", cd, 56, 0, 0, text_filesize, 1)
    cd[ident_off:ident_off + len(IDENT)] = IDENT
    for slot, h in special.items():
        start = hash_off - slot * 32
        cd[start:start + 32] = h
    for i in range(n_code):
        chunk = bytes(data[i * page:min((i + 1) * page, code_limit)])
        cd[hash_off + i * 32:hash_off + (i + 1) * 32] = hashlib.sha256(chunk).digest()

    superblob = bytearray()
    superblob += struct.pack(">III", 0xFADE0CC0, super_len, 3)
    offset = 12 + 3 * 8
    for slot, blob in ((0, bytes(cd)), (5, ent), (7, der)):
        superblob += struct.pack(">II", slot, offset)
        offset += len(blob)
    superblob += cd + ent + der
    assert len(superblob) == super_len
    return bytes(data[:code_limit]) + bytes(superblob)


def main():
    if PKG.exists():
        shutil.rmtree(PKG)
    APP.mkdir(parents=True)
    (PKG / "DEBIAN").mkdir(parents=True)

    signed = sign(bytearray((ROOT / "src" / "SolovBrowser").read_bytes()))
    exe = APP / "SolovBrowser"
    exe.write_bytes(signed)
    exe.chmod(0o755)
    for icon in (ROOT / "icons").glob("Icon-*.png"):
        shutil.copy(icon, APP / icon.name)
    for res in ("ai-snapshot.js", "ai-inspect.js", "ai-exec.js", "ai-system-prompt.txt"):
        shutil.copy(ROOT / "src" / res, APP / res)

    info = {
        "CFBundleDisplayName": "索洛夫瀏覽器",
        "CFBundleExecutable": "SolovBrowser",
        "CFBundleIdentifier": "com.solov.solovbrowser",
        "CFBundleInfoDictionaryVersion": "6.0",
        "CFBundleName": "SolovBrowser",
        "CFBundlePackageType": "APPL",
        "CFBundleShortVersionString": VERSION,
        "CFBundleVersion": "122",
        "CFBundleDevelopmentRegion": "zh-Hant",
        "LSRequiresIPhoneOS": True,
        "MinimumOSVersion": "16.0",
        "UIDeviceFamily": [1, 2],
        "CFBundleIcons": {"CFBundlePrimaryIcon": {
            "CFBundleIconName": "Icon-60",
            "CFBundleIconFiles": ["Icon-40@2x", "Icon-40@3x", "Icon-60@2x", "Icon-60@3x"]}},
        "CFBundleIcons~ipad": {"CFBundlePrimaryIcon": {
            "CFBundleIconFiles": ["Icon-40@2x", "Icon-60@2x", "Icon-60@3x"]}},
        "UIApplicationSceneManifest": {
            "UIApplicationSupportsMultipleScenes": False,
            "UISceneConfigurations": {
                "UIWindowSceneSessionRoleApplication": [
                    {"UISceneConfigurationName": "Default Configuration",
                     "UISceneDelegateClassName": "SBSceneDelegate"},
                ],
            },
        },
        "UISupportedInterfaceOrientations": [
            "UIInterfaceOrientationPortrait",
            "UIInterfaceOrientationLandscapeLeft",
            "UIInterfaceOrientationLandscapeRight"],
        "NSAppTransportSecurity": {"NSAllowsArbitraryLoads": True},
    }
    (APP / "Info.plist").write_bytes(plistlib.dumps(info, fmt=plistlib.FMT_BINARY))

    installed_kb = sum(p.stat().st_size for p in APP.rglob("*") if p.is_file()) // 1024 + 1
    (PKG / "DEBIAN" / "control").write_text(
        "Package: com.solov.solovbrowser\n"
        "Name: SolovBrowser\n"
        "Description: 索洛夫瀏覽器 iOS 移植版（多分頁、書籤、歷史、使用者腳本、AI 助手；arm64，iPhone 8 Plus / iOS 16）\n"
        "Maintainer: Solov\n"
        "Author: Solov\n"
        "Section: Applications\n"
        "Priority: optional\n"
        "Architecture: iphoneos-arm64\n"
        f"Version: {VERSION}\n"
        "Depends: firmware (>= 16.0)\n"
        f"Installed-Size: {installed_kb}\n", encoding="utf-8")
    postinst = PKG / "DEBIAN" / "postinst"
    postinst.write_text(
        "#!/bin/sh\n"
        "APP=\"/var/jb/Applications/SolovBrowser.app\"\n"
        "if [ -x /var/jb/usr/bin/uicache ]; then\n"
        "    /var/jb/usr/bin/uicache -p \"$APP\" >/dev/null 2>&1 || true\n"
        "elif command -v uicache >/dev/null 2>&1; then\n"
        "    uicache -p \"$APP\" >/dev/null 2>&1 || true\n"
        "fi\n"
        "mkdir -p /var/mobile/SolovBrowser 2>/dev/null || true\n"
        "chown mobile:mobile /var/mobile/SolovBrowser 2>/dev/null || true\n"
        "exit 0\n")
    postinst.chmod(0o755)
    postrm = PKG / "DEBIAN" / "postrm"
    postrm.write_text(
        "#!/bin/sh\n"
        "if [ \"$1\" = \"remove\" ] || [ \"$1\" = \"purge\" ]; then\n"
        "    if [ -x /var/jb/usr/bin/uicache ]; then\n"
        "        /var/jb/usr/bin/uicache >/dev/null 2>&1 || true\n"
        "    elif command -v uicache >/dev/null 2>&1; then\n"
        "        uicache >/dev/null 2>&1 || true\n"
        "    fi\n"
        "fi\n"
        "exit 0\n")
    postrm.chmod(0o755)

    for d in [PKG, *PKG.rglob("*")]:
        if d.is_dir():
            d.chmod(0o755)
        elif d.name not in ("SolovBrowser", "postinst", "postrm"):
            d.chmod(0o644)
    out = ROOT / f"com.solov.solovbrowser_{VERSION}_iphoneos-arm64.deb"
    subprocess.run(["dpkg-deb", "--root-owner-group", "-Zgzip", "--build",
                    str(PKG), str(out)], check=True)
    print(out, out.stat().st_size)

if __name__ == "__main__":
    main()
