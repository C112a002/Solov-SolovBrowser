#!/bin/sh
# Build SolovBrowser iOS (arm64, A11 / iPhone 8 Plus, iOS 16) + rootless .deb.
# Same toolchain lessons as SolovAiAuto: plain arm64 (not arm64e),
# -no_fixup_chains, ldid-format DER entitlements, correct symbol->library buckets.
set -e
cd "$(dirname "$0")"
LLVM=/usr/lib/llvm-23/bin
$LLVM/clang -target arm64-apple-ios16.0 -fobjc-arc -fblocks -O2 -Wall \
    -Wno-incompatible-pointer-types -Wno-arc-performSelector-leaks \
    -fno-objc-constant-literals -c src/main.m -o src/main.o
python3 - <<'PY'
import subprocess, pathlib
from collections import defaultdict
out = subprocess.check_output(['/usr/lib/llvm-23/bin/llvm-nm', '-u', 'src/main.o'], text=True)
syms = [l.strip() for l in out.splitlines() if l.strip()]
def bucket(s):
    if s.startswith('_OBJC_'):
        name = s.split('$_')[-1]
        if name.startswith('WK'): return 'WebKit'
        if name.startswith('UI'): return 'UIKit'
        if name.startswith('CA'): return 'QuartzCore'
        if name.startswith('LS'): return 'MobileCoreServices'
        return 'Foundation'  # incl. NSLayoutConstraint
    if s.startswith(('_SecItem', '_kSec')): return 'Security'
    if s in ('_UIApplicationMain', '_UIImagePNGRepresentation'): return 'UIKit'
    if s.startswith('_NS') and s not in ('__NSConcreteGlobalBlock', '__NSConcreteStackBlock'):
        return 'Foundation'
    if s == '___CFConstantStringClassReference': return 'CoreFoundation'
    if 'objc' in s: return 'objc'  # incl. ___objc_personality_v0 (libobjc)
    return 'System'  # dispatch, blocks runtime, libc
libs = {
 'Foundation': ('/System/Library/Frameworks/Foundation.framework/Foundation', 'stubs/Foundation.framework/Foundation.tbd'),
 'CoreFoundation': ('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation', 'stubs/CoreFoundation.framework/CoreFoundation.tbd'),
 'UIKit': ('/System/Library/Frameworks/UIKit.framework/UIKit', 'stubs/UIKit.framework/UIKit.tbd'),
 'WebKit': ('/System/Library/Frameworks/WebKit.framework/WebKit', 'stubs/WebKit.framework/WebKit.tbd'),
 'QuartzCore': ('/System/Library/Frameworks/QuartzCore.framework/QuartzCore', 'stubs/QuartzCore.framework/QuartzCore.tbd'),
 'Security': ('/System/Library/Frameworks/Security.framework/Security', 'stubs/Security.framework/Security.tbd'),
 'MobileCoreServices': ('/System/Library/Frameworks/MobileCoreServices.framework/MobileCoreServices', 'stubs/MobileCoreServices.framework/MobileCoreServices.tbd'),
 'objc': ('/usr/lib/libobjc.A.dylib', 'stubs/libobjc.tbd'),
 'System': ('/usr/lib/libSystem.B.dylib', 'stubs/libSystem.tbd'),
}
b = defaultdict(list)
for s in syms: b[bucket(s)].append(s)
b['System'].append('dyld_stub_binder')
for name, (install, path) in libs.items():
    p = pathlib.Path(path); p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text("--- !tapi-tbd\ntbd-version: 4\ntargets: [ arm64-ios ]\n"
                 f"install-name: '{install}'\ncurrent-version: 1\ncompatibility-version: 1\n"
                 "exports:\n  - targets: [ arm64-ios ]\n"
                 f"    symbols: [ {', '.join(sorted(b[name]))} ]\n...\n")
print({k: len(v) for k, v in b.items()})
PY
$LLVM/ld64.lld -arch arm64 -platform_version ios 16.0 16.5 \
    -no_fixup_chains -adhoc_codesign \
    -L stubs -F stubs -o src/SolovBrowser src/main.o \
    -lobjc -lSystem \
    -framework Foundation -framework CoreFoundation \
    -framework UIKit -framework WebKit -framework QuartzCore \
    -framework Security -framework MobileCoreServices \
    -rpath /var/jb/Library/Frameworks -rpath /var/jb/usr/lib \
    -rpath @loader_path/.jbroot/Library/Frameworks \
    -rpath @loader_path/.jbroot/usr/lib
python3 package.py
