# 繪師去哪了 助手（瀏覽器擴充功能）

常駐在網頁右側的側邊欄：在繪師的個人頁一鍵偵測名稱、頭像與簡介裡的其他平台連結，確認後加入「[繪師去哪了](https://artistwhere.com)」資料庫，或只存在自己的電腦。也能在側邊欄搜尋、篩選網站上的繪師，管理自己的收藏。繪師的帳號被停權、刪除或搬家時，你還能找到他。

- 網站：<https://artistwhere.com>
- Chrome 商店：<https://chromewebstore.google.com/detail/clilipmdghipcmgfmgmaonoihlmaonij>
- 隱私權政策：<https://artistwhere.com/privacy.html>
- 功能說明：<https://artistwhere.com/about.html>

## 安裝

**Chrome：直接到 [Chrome 線上應用程式商店](https://chromewebstore.google.com/detail/clilipmdghipcmgfmgmaonoihlmaonij) 安裝**，之後會自動更新，這是最簡單的方式。

Edge、Brave 或想自己從原始碼安裝的人，用下面的手動安裝（Chromium 系列瀏覽器都可以）：

1. 到 [Releases](../../releases/latest) 下載 `deadlive-extension-tester-版本號.zip`（版本號以最新版為準）。
2. **解壓縮**到一個固定的資料夾（例如 `文件/deadlive-extension`）。安裝後不要刪除或移動這個資料夾，瀏覽器是直接從這裡讀檔案的。
3. 網址列輸入 `chrome://extensions`（Brave 是 `brave://extensions`，Edge 是 `edge://extensions`）。
4. 打開右上角的「**開發人員模式**」。
5. 按左上角「**載入未封裝項目**」，選剛才解壓縮出來的資料夾（裡面直接看得到 `manifest.json` 的那一層）。
6. 按網址列右邊的拼圖圖示，找到「繪師去哪了 助手」，按旁邊的圖釘，之後點圖示就會打開右側的側邊欄。

## 使用

點工具列的擴充功能圖示，右側會打開側邊欄。上方的「網站／私人」決定資料存到哪裡：

- **網站：** 加入「繪師去哪了」資料庫，網站會定期檢查連結有沒有失效。要先到 https://artistwhere.com 用 Google 或 Discord 登入，擴充功能沿用網站的登入狀態。
- **私人：** 不用登入，卡片只存在這台瀏覽器，不上傳網站。可以分收藏夾、改名、移除連結、匯出備份。私人卡片沒有失效偵測，**移除擴充功能時資料會被清空，請記得匯出備份**。

側邊欄有兩個分頁：

1. **這一頁：** 打開繪師的個人頁（X、Pixiv、Facebook、Instagram、BOOTH 等都可以），側邊欄會讀出名稱、頭像與其他平台連結。逐條決定要不要加入，確認後按大按鈕送出。網站上已經有同一位時，會顯示現有的卡片，讓你選補上新連結或另建一張。網頁還沒載好時，可以按「連同網頁重新整理」。
2. **瀏覽：** 搜尋網站上的繪師（名稱、帳號或舊網址都可以），「篩選」可以組合條件，例如「X 已失效但 IG 還在」。「★ 收藏」管理自己的收藏；選好「按 ☆ 直接加入」的收藏後，按卡片上的 ☆ 就直接加入。

## 它會讀取什麼

- 側邊欄開著時，會讀取目前分頁的網址，用來判斷是不是個人頁；在個人頁上才讀取頁面公開顯示的名稱、頭像網址與連結。
- 不收集瀏覽紀錄，不投放廣告。
- 網站模式：只有你按下確認才會把繪師資料送到 artistwhere.com。
- 私人模式：卡片不會上傳。但偵測時有些步驟會經過網站伺服器，例如還原 X 的 t.co 短網址、展開部分連結頁、顯示部分網站的頭像（有防盜連）。這些只用來取得資料，網站不會儲存。

## 更新版本

1. 從 Releases 下載新的 zip，解壓縮並**覆蓋**舊資料夾的內容。
2. 回到 `chrome://extensions`，在「繪師去哪了 助手」卡片按重新整理圖示（↻）。
3. 已經開著的網頁要重新整理一次，新版才會生效。

手動安裝的版本不會自動更新。想改用商店版（Chrome 會自動更新），請先在 `chrome://extensions` 移除手動安裝的版本，再到商店安裝。

## 意見回饋

遇到問題、有功能建議，或想要求移除、更正站上的資料，歡迎到 [Issues](../../issues/new/choose) 留言（需要 GitHub 帳號）。這裡是公開的；涉及個人資料的事，請登入網站後用首頁右上角的「意見」按鈕，只有管理員看得到。

## 原始碼

`source/` 資料夾是這個擴充功能的完整原始碼（TypeScript），Releases 裡的 zip 就是用它建置出來的，可以自行比對。`source/vendor/` 是和網站共用的程式（網址比對、搜尋條件、篩選視窗），直接從網站專案複製過來。

建置需要 Node.js 與 esbuild（`npm i -D esbuild`）：

```
cd source
esbuild background.ts --bundle --outfile=background.js --target=chrome120 --define:__API_BASE__='"https://artistwhere.com"'
esbuild popup/popup.ts --bundle --outfile=popup/popup.js --target=chrome120 --define:__API_BASE__='"https://artistwhere.com"'
for f in twitter facebook pixiv instagram generic; do esbuild content/$f.ts --bundle --outfile=content/$f.js --target=chrome120; done
```

## 常見問題

- **找不到「載入未封裝項目」：** 右上角「開發人員模式」沒開。
- **載入時說「找不到資訊清單」：** 選到上一層資料夾了，要選裡面直接有 `manifest.json` 的那一層。
- **按送出出現網路或權限錯誤：** 先確認網站已登入，再確認用的是這個 repo 的 zip。
- **一直顯示「偵測中」：** 擴充功能裝好或更新前就開著的分頁讀不到，按「連同網頁重新整理」。瀏覽器內建頁面（`chrome://`、商店頁）不允許擴充功能執行。
- **頭像沒出現：** 部分網站的頭像要經過伺服器轉送才顯示，稍等一下或重新開啟側邊欄。

## 解除安裝

`chrome://extensions` 找到「繪師去哪了 助手」，按「移除」。擴充功能不會在你的電腦留下其他資料；私人卡片也會一起刪除，要留著請先匯出備份。

## 問題回報

登入網站後按右上角的「意見」，或在這個 repo 開 Issue。
