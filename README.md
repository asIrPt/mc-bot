# MC 聊天桥

把 Minecraft 里的聊天和 DSH 会话接起来，双向。

- **进**：`mine.js` 把场上说的话追加到 `xym_chat.log`，插件增量读，转成会话消息。
- **出**：会话答完这一轮，插件把它写成 `说 xxx` 丢进 `xym_inbox.txt`，由 `mine.js` 说进聊天框。

## 装

```yaml
# cordis.patch.yml
- insert:
    - id: mc-chat-bridge
      name: '@local/mc-chat-bridge'
      config:
        allowNames: [asIrPt]
        pollMs: 1500
```

用 Plugin Manager 的「添加插件」指向这个目录即可。改完 `index.js` 要重新装一次才会加载新代码。

## 目标会话

投递目标按这个顺序取：

1. `~/.dsh-qqbot/workspace/mc/target.json`：`{ "sessionId": "session-..." }`
2. 配置里的 `targetSessionId`

每次投递前都重读 `target.json`，换会话改这一个文件就行。

## 装一遍的完整清单

别人第一次装，卡的就这三处，按顺序做完：

1. **装插件**：Plugin Manager → 添加插件 → `github:asIrPt/mc-bot#main`。
2. **建目录**：`~/.dsh-qqbot/workspace/mc/`（Windows 是 `%USERPROFILE%\.dsh-qqbot\workspace\mc\`）。没装别的插件时这个目录不存在，要自己建，里面放两张空文件 `xym_chat.log`、`xym_inbox.txt`。
3. **填会话 id**：复制 `target.json.example` 为 `target.json`，把 `sessionId` 换成你自己的——在 DSH 网页地址栏里那段 `session-...`。不填这一步，插件能装能跑，但回答永远送不回去，只会在日志里留一条 warn。
4. **跑 bot**：新建一个空目录，`npm i mineflayer`，把 `bot/bridge-bot.mjs` 拷进去，设环境变量后 `node bridge-bot.mjs`。
5. **起服务端**，进游戏说话。

改过 `index.js` 之后要重新装一次才会加载新代码，跟本地目录安装一样。

### target.json.example

```json
{ "sessionId": "session-替换成你自己的" }
```

目标会话按这个顺序取：`target.json` → 配置里的 `targetSessionId`。每次投递前都重读，所以换会话只要改这个文件。

## 两种模式

| 模式 | 听什么 | 怎么回 |
| --- | --- | --- |
| `chat`（默认） | 公屏 | 插件写「说 xxx」，bot 念到公屏 |
| `whisper` | 私信 | 插件写「私聊 名字 xxx」，bot 私发给那个人 |

公开服建议用 `whisper`：公屏上所有人都看得见，一个 bot 每句都答很容易被人注意到。私信模式要那个服允许 `/msg`——不少服对新号有等级或时长门槛。

## 对端要做什么

`bot/bridge-bot.mjs` 是一份能直接跑的最小实现，拷出去改环境变量就行：

```powershell
$env:MC_HOST='127.0.0.1'
$env:MC_NAME='BridgeBot'
$env:MC_LISTEN='both'
node bridge-bot.mjs
```

它只做三件事：把听到的聊天/私信写进 `xym_chat.log`；读 `xym_inbox.txt`；把「说」念到公屏、「私聊」发给指定的人。

正版服换成 `MC_AUTH=microsoft`、`MC_PASSWORD=<邮箱>`，第一次会打印设备码，去浏览器里登一次，令牌缓存在 `profiles/`，之后免登录。

如果你已经有自己的 bot，只需要照抄下面这两段：

```js
import fs from 'node:fs'
import path from 'node:path'

const HOME = path.dirname(new URL(import.meta.url).pathname.slice(1))
const CHATLOG = path.join(HOME, 'xym_chat.log')
const INBOX = path.join(HOME, 'xym_inbox.txt')

// 1) 场上听到的话，一行一条写进日志（自己说的不写，免得回声）
bot.on('chat', (username, message) => {
  if (username === bot.username) return
  fs.appendFileSync(CHATLOG, `${username}: ${message}\n`, 'utf8')
})

// 2) 收件箱里出现「说 xxx」就念进聊天框
let offset = 0
setInterval(() => {
  let size
  try { size = fs.statSync(INBOX).size } catch { return }
  if (size <= offset) return
  const fd = fs.openSync(INBOX, 'r')
  const buf = Buffer.alloc(size - offset)
  try { fs.readSync(fd, buf, 0, buf.length, offset) } finally { fs.closeSync(fd) }
  offset = size
  for (const raw of buf.toString('utf8').split('\n')) {
    const m = /^说\s*(.+)$/.exec(raw.trim())
    if (!m) continue
    const text = m[1].replace(/\s+/g, ' ')
    for (let i = 0; i < text.length; i += 200) bot.chat(text.slice(i, i + 200))
  }
}, 700)
```

两个文件路径都在 `~/.dsh-qqbot/workspace/mc/` 下，和插件的默认配置对得上。

## 配置

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `logFile` | `~/.dsh-qqbot/workspace/mc/xym_chat.log` | 要盯的聊天日志 |
| `inboxFile` | `~/.dsh-qqbot/workspace/mc/xym_inbox.txt` | 回灌命令写到这里 |
| `targetSessionId` | 空 | 兜底会话 id，`target.json` 优先 |
| `allowNames` | `["asIrPt"]` | 只转这些玩家说的话 |
| `pollMs` | `1500` | 轮询间隔，最小 300 |

## 已知限制

- 出站只在「游戏里问过一句、五分钟内」触发一次，避免 QQ 这边聊天时往游戏里刷屏。
- 出站会去掉 markdown 记号并截到 220 字，因为聊天框装不下。
- 服务端关着、机器人没上线时，什么都收不到。
- 不直接 `import '@deepseek-ai/dsh-llm'`：本地目录安装的 bundle 解析不到 dsh 安装里的包，所以消息对象在插件里自己拼。

## 许可证

MIT。
