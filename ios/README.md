# SolovBrowser iOS 移植版

目標裝置:iPhone 8 Plus / iOS 16.7.16 / Dopamine 無根越獄(rootless)。
原生 UIKit + UIWebView（舊版程序內 WebKit）重寫。WKWebView 的網頁程序在越獄平台 App 會被系統立即終止（黑/白畫面），故改用程序內引擎；截圖保留、PDF 存檔移除,與桌面 exe 版(Electron)是兩份獨立程式,互不影響。

## 安裝
把 `com.solov.solovbrowser_1.0.0_iphoneos-arm64.deb` 用 Sileo / Zebra / Filza 安裝,
或終端機 `dpkg -i` 後 `uicache -p /var/jb/Applications/SolovBrowser.app`。
資料存在 `/var/mobile/SolovBrowser/`(書籤、歷史、腳本、設定、AI 設定、下載)。

## 保留的功能
- 多分頁(切換/新增/關閉)、雙頁上下分割
- 網址列搜尋(Google/Bing/DuckDuckGo/Yahoo)、書籤、歷史紀錄
- 擴充套件(使用者腳本):新增/編輯/啟用開關、網址限定(網域、*.網域、* 樣式、!排除)、立即執行
- 頁面尋找、下載管理(攔截下載型檔案,存到 /var/mobile/SolovBrowser/Downloads)
- AI 助手:BYOK(端點/Key/模型,OpenAI 相容或 Anthropic 格式),快照→計畫→執行,
  高風險操作確認、密碼欄位保護(與桌面版同一套頁面程式)
- 開發者工具子集:頁面資訊、Console 日誌、JS 執行、截圖/PDF 存檔、清除本站資料、工具箱
- 追蹤器攔截(JS 移除已知追蹤器元素)、自訂 User-Agent、首頁設定
- Safari 識別 UA(Google 登入用)

## 移除的功能(iOS 16 WKWebView 無法正常運作)
- .onion / Tor:iOS 16 的 WKWebView 沒有代理 API(proxyConfigurations 是 iOS 17+),
  無法把流量導向 Tor SOCKS;開 .onion 會提示改用桌面版
- 無頭模式(手機沒有命令列使用情境)
- 網路請求紀錄、裝置模擬(WKWebView 不提供)
- 視窗版面/主題深度自訂、快速鍵、備援 AI

## 建置
`sh build.sh`(clang + ld64.lld + stub .tbd,無需 Apple SDK;
plain arm64 非 arm64e、-no_fixup_chains、ldid 格式 DER entitlements)。

## 1.2.0 對齊 exe 版
版面比照 exe:上方分頁列、工具列(上一頁/下一頁/重新整理/網址列/星號)、功能列(首頁/配置/腳本/書籤/歷史/AI/開發/下載/尋找/設定)、方塊區。畫面配置:單一分頁/自動網格/左右並排/上下堆疊,方塊標題列(使用中強調色、眼睛收起、放大、關閉)。分頁操作:複製、關閉其他、重新開啟已關閉、自動重新整理、靜音。@yt/@g/@wiki/@gh 搜尋關鍵字、啟動還原分頁、書籤匯出/匯入 HTML、Tampermonkey 檔頭解析、元素挑選器、檢視原始碼、配色 7 種、AI 供應商預設(OpenAI/Anthropic/Gemini/Grok/Ollama/LM Studio)、清除瀏覽資料、匯出設定、還原預設。
仍移除(iOS 無法正常運作):.onion/Tor、無頭模式、網路紀錄、裝置模擬、PDF 存檔、鍵盤快速鍵、自訂 CSS。

## 1.2.1 稽核修復
面板頁顯示導覽列(返回/標題/右上切換鈕,只有瀏覽器主頁隱藏)、各面板頂部改用 safeAreaInsets(8 Plus 狀態列 20,不再寫死 47 或留 100 死空間);功能列新增「分頁」入口(分頁管理面板原本無入口),分頁清單關閉改走 closeTabAt 正確移除畫面;分頁列 ✕ 改獨立按鈕可關閉(單一模式亦可);提示彈窗呈現在最上層面板;點方塊標題列/網頁區設為使用中分頁,收起使用中分頁會改選可見分頁;方塊版面防負寬高(最小尺寸換行/上限、直向兩分頁上下堆疊、窄方塊收起標題列控制鈕);起始頁旗標(網址列不顯示 about:blank、星號不書籤起始頁、重新整理重載起始頁、起始頁搜尋載入來源方塊);清單列改兩行顯示副標題。

## 1.2.2 邊界修復
關閉使用中分頁後,若新的使用中分頁是已收起(hidden)的,改選第一個還在畫面上的分頁;全部都收起時把使用中分頁放回畫面,避免網址列指向看不到的分頁、收起旗標與顯示不一致。
