# 索洛夫瀏覽器 (Solov Browser)

同一個視窗同時顯示多個分頁的瀏覽器,Windows 桌面版(Electron)與 iOS 越獄移植版。

## 結構

- `desktop/` — Windows / Electron 版原始碼。功能、安裝與使用見 [desktop/README.md](desktop/README.md)。
  - 產生 exe:在 `desktop/` 雙擊 `build.bat`(需 Node.js LTS);先試用雙擊 `run.bat`。
  - 測試:`cd desktop && npm test`
  - 注意:內建 Tor 的 `tor/tor.exe` 與圖示等二進位檔不在原始碼樹裡,完整可打包版本請下載 Releases / 儲存庫根目錄的 `SolovBrowser（N）.zip`。
- `ios/` — iPhone 8 Plus / iOS 16.7.16 Dopamine 無根越獄移植版(deb)。見 [ios/README.md](ios/README.md)。
  - 完整版(含 deb 與圖示)請下載 `SolovBrowser-iOS（N）.zip`。
- 根目錄的兩個 zip 是目前發行包:exe 版與 iOS 版分開,不放在同一個 zip。

## 主要功能(桌面版)

多分頁方塊並排(單一/網格/左右/上下)、使用者腳本(擴充功能)、Chrome 商店擴充套件安裝、
內建 AI 助手(BYOK)、Google 登入修復、書籤/歷史、頁面尋找、下載管理、開發者工具、
.onion/Tor、無頭模式、無痕分頁、閱讀模式、深度自訂(外觀/版面/搜尋引擎/快速鍵)。

## 授權

MIT License,見 [LICENSE](LICENSE)。內建 Tor 來自 Tor Project 官方 expert bundle,授權見 zip 內 `tor/` 附帶文件。
