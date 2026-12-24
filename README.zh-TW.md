# LeetCode Practice

*[English](README.md) · 繁體中文*

在 VS Code 裡練 LeetCode 的擴充套件，為**間隔複習**設計：題目資料夾帶題號，
方便搭配 [archive.py / search.py](https://github.com/MyTeamAce/leetcode) 那套流程歸檔與撈出該複習的題。

> 這是從零重寫的專案，不是任何既有擴充套件的 fork。
> 靈感來自 [Ayanrocks/better-leetcode](https://github.com/Ayanrocks/better-leetcode)，
> 但沒有沿用它的程式碼。

## 目前功能

### 登入

點側邊欄或狀態列，瀏覽器會開啟 LeetCode；在那邊授權完，VS Code 自己就會接到 session，
不用複製任何東西。

憑證存在 VS Code 的 secret storage（綁擴充套件 id，不會落到設定檔），
**存之前會先向 LeetCode 驗證一次**，過期或無效當下就知道，原本登入的帳號也不受影響。

因為授權是把 session 放在網址裡交回來的，回呼只在三個條件同時成立時才接受：
這裡發起的授權還在有效期內（五分鐘）、位址是這個擴充套件、而且只接受一次。
否則任何一個連結都能塞一份別人的 session 進來。

<details>
<summary><b>改用 cookie 登入</b></summary>

在命令面板執行 **LeetCode Practice: Sign In with Cookie**。這是瀏覽器授權到不了的環境唯一的路：
OS 沒註冊 `vscode://` 協定、Remote SSH 或 dev container（回呼要跨機器）、網頁版 VS Code、
或 LeetCode 改掉授權頁。

1. 在瀏覽器登入 <https://leetcode.com>
2. 開 DevTools（F12），切到 **Network** 分頁
3. 重新載入頁面，點任一個發往 `leetcode.com` 的請求，找 **Request Headers → Cookie**
4. 把那整行複製貼上

那行很長、絕大部分都用不到。實際只讀這兩個，你也可以只貼這兩個、順序不拘：

```
LEETCODE_SESSION=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...; csrftoken=8kZQ2nR7...
```

session 幾週後會過期，屆時 Test / Submit 會開始出現「session may have expired」，重新登入即可。

</details>

### 側邊欄

- **Daily Challenge** — 今天的每日挑戰題，一列
- **Study Lists** — 先是你自己的收藏清單，再是 LeetCode 官方計畫（Top Interview 150、LeetCode 75 等），
  依「計畫 → 章節 → 題目」展開並顯示各自解出幾題。你的清單有列表查詢可用，官方計畫沒有，
  所以要顯示哪些寫在設定裡。
- **Contests** — 即將開始的比賽（含倒數），以及最近十幾場已結束的。
  **已結束的可以展開成題目**，每題都能像平常一樣打開來練 —— 那才是可練的部分；
  尚未開始的沒有題目，點擊會開網站（計時與排行榜在那邊）。
- **Problems** — 全題庫 4,000 多題，可搜尋。清單快取在磁碟，超過 7 天才在背景重抓；
  未搜尋時只列前 500 題（四千列沒人會滑，搜尋才是入口）。
  搜尋純數字時比對題號前綴，所以打 `17` 會看到 17、170、171… 而不是被 1700 系列淹沒

提交後，所有顯示這題的地方會立刻更新：通過就標成已解出，沒過就標成試過，不必等一週一次的重抓。
在這個視窗或其他視窗登入、登出，跟帳號有關的內容都會重新抓。

### 圖示：顏色帶難度，形狀帶進度

一個圖示同時回答「多難」和「我做過了嗎」：

| 狀態 | 圖示 | 顏色 |
| --- | --- | --- |
| 沒碰過 | 空心圓 | 綠 Easy / 黃 Medium / 紅 Hard |
| 試過沒過 | 實心圓 | 同上 |
| 已解出 | 打勾圓 | 同上 |
| 付費題 | 鎖頭 | 同上 |

顏色用 VS Code 的 `charts.green` / `yellow` / `red`，跟著你的主題走，不寫死色碼。

### 點題目

在 `storagePath` 底下建 `<題號>-<titleSlug>/`（例如 `3028-ant-on-the-boundary/`）：

```
3028-ant-on-the-boundary/
├─ main.py           # LeetCode 的模板
├─ testcases.txt     # 全部範例測資
└─ .metadata.json    # 題號、內部 id、每個檔案的語言、一組測資佔幾行
```

也可以在命令面板執行 **LeetCode Practice: Open Problem**，用題號或標題開題，不必經過側邊欄。

程式碼開在編輯器，題目說明開在旁邊的面板（不搶焦點，游標直接落在編輯器）。

- **重開同一題不會覆蓋你寫過的東西** — 既有的 `main.*` 與 `testcases.txt` 一律保留，
  每個檔案記錄的語言也不變：用 PostgreSQL 寫的 `main.sql` 重開後還是 PostgreSQL，
  即使資料庫題沒有提供預設語言
- Python 3 模板會補上**它自己真正用到的** typing 匯入。LeetCode 給的模板寫
  `def twoSum(self, nums: List[int])` 但沒有 import，直接在本機跑會 `NameError`；
  補的只有模板提到的名字（`two-sum` 只補 `List`、`add-two-numbers` 只補 `Optional`），
  不是一包「可能會用到」的清單
- 題目說明面板不載入任何 script，CSP 只允許行內樣式與遠端圖片

### 切換語言

編輯器標題列的按鈕會列出這題支援的語言（多數題目 19 種）。選了之後，新語言的模板會
**寫在原檔案旁邊**而不是取代它 —— 同一題可以同時有 `main.py` 和 `main.rs`，
因為「用另一個語言重寫解過的題」是練習方法，不是意外。Test / Submit 一律看你開著哪個檔案。
各種 SQL 方言共用 `main.sql`，所以改選別的方言時會沿用同一個檔案，並記下新的方言。

### 測試與提交

開著解題檔時，`Ctrl+Shift+Enter` 拿 `testcases.txt` 的測資跑一次、`Ctrl+Enter` 正式提交，
兩個也都在編輯器標題列有按鈕。兩組快捷鍵都刻意不用標點鍵：微軟注音這類輸入法會把
「Ctrl＋標點」轉成全形符號，VS Code 根本收不到按鍵。結果顯示在底部的 **LeetCode Results** 面板（跟終端機、輸出同一排）：
判定、時間記憶體、每組測資與預期輸出並排、以及編譯或執行期錯誤。
每組測資是否通過，看判題系統對各組的判定，而不是比對輸出文字和預期輸出，
所以題目接受任意順序時，順序不同的答案也會標成通過。
放在那裡而不是編輯器分頁，是因為結果是「瞄一眼」的東西，程式碼應該留在畫面上。提交會先問一次，因為那會記在你的帳號上。

測試用的是 `testcases.txt` 在編輯器裡的內容，沒存檔也算。一次只跑一個：
LeetCode 還在判上一個時再按，只會提示你，而不是吃一個 429。

每個檔案送出的語言是**建立它時記下的語言**，不是資料夾的 —— 同一題可以同時有 `main.py`
和 `main.rs`，你在哪個檔案按提交就送那個語言。只有解題檔才有這些按鈕，
放在旁邊的 `notes.md` 不會有。

**關於 Cloudflare**：判題端點有機器人防護，它在讀任何標頭之前先驗 TLS 指紋 ——
實測 `interpret_solution`、`submit`、`check` 三個端點，用 Node 自己的 HTTP 堆疊
（不管有沒有加瀏覽器標頭）全部回 403 加 `cf-mitigated: challenge`。
所以這三個請求走 [impit](https://github.com/apify/impit)，它以 Chrome 的方式完成握手，
同樣的端點就會由 LeetCode 自己回應。impit 是原生模組，所以 VSIX 是分平台的。

## 設定

| 設定 | 說明 |
| --- | --- |
| `leetcodePractice.storagePath` | 題目資料夾建在哪：絕對路徑、以 `~` 開頭的路徑，或相對於第一個 workspace 資料夾的路徑。留空則用第一個 workspace 資料夾底下的 `solutions/`；如果也沒開資料夾，解答會存進擴充套件自己的儲存區，並跳出警告 |
| `leetcodePractice.defaultLanguage` | 開題時用哪個語言的模板（`python3`、`cpp`、`rust`…） |
| `leetcodePractice.studyPlans` | 側邊欄要顯示哪些學習計畫，用網址裡的 slug。空清單就不顯示 |

有三個指令沒有按鈕、只在命令面板裡：**Change Default Language**、
**Sign In with Cookie**、以及 **Clear Cache**（丟掉題庫快取與讀過的解答，
不會動到你自己的檔案）。

### 看別人的解法

編輯器標題列的討論按鈕會列出這題最多讚的社群解答（含讚數、瀏覽、留言數），
選一篇就以 Markdown 預覽開在程式碼旁邊。那些文章本來就是 Markdown，
所以直接用 VS Code 內建預覽 —— 不必多帶 Markdown 渲染器或 HTML 清洗套件，
程式碼區塊還自帶語法highlight、可以直接複製。文章快取在 global storage 而不是題目資料夾裡，
因為那是別人的作品，而歸檔流程會把解答旁邊的東西一起收走。

## 開發

```bash
bun install
```

```bash
bun run compile
```

F5 啟動 Extension Development Host（預設帶 `--disable-extensions`，
只跑這一支，避免其他擴充套件的雜訊與崩潰）。

```bash
bun run typecheck
```

```bash
bun run lint
```

```bash
bun test
```

測試涵蓋的是「錯了不會有人告訴你」的那些地方：判題 payload 的解讀、社群文章的轉義還原、
提交時該送哪個語言、以及 LeetCode 在不同地方用不同詞彙的正規化。
資料用真實跑出來的 payload 當 fixture，所以不需要憑證也不需要網路。
`scripts/` 底下那些會打真實 API，維持手動執行。

慣例與已知的 LeetCode API 行為記在 [AGENTS.md](AGENTS.md)。

## 授權

MIT，見 [LICENSE](LICENSE)。
