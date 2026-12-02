# MC 聊天桥

把 Minecraft 里的聊天和 DSH 会话接起来，双向。

## 怎么走

1. mineflayer 那个 bot（`bot/bridge-bot.mjs`）把场上听到的话追加到 `~/.dsh-qqbot/workspace/mc/xym_chat.log`，一行一条，格式 `名字: 内容`。
2. 插件每 `pollMs` 毫秒看一次这个文件，只读上次之后新增的字节，按行切开。
3. 只有 `allowNames` 里的玩家说的话会被转出来，以 `[MC 聊天] 名字: 内容` 的形式投进目标会话（`agent.followup`）。
4. 会话答完这一轮，插件把它写进 `xym_inbox.txt`：`chat` 模式写「说 xxx」，`whisper` 模式写「私聊 名字 xxx」；bot 读到就念出来或私发出去。
5. 以 `<<`（动作协议）、`/`（原版命令）、`!` 开头的行直接跳过。

出站只在「游戏里刚问过一句、五分钟内」触发一次，避免在 QQ 这边聊天时往游戏里刷屏；写进聊天框前会去掉 markdown 记号并截到 220 字。

## 目标会话

投递目标按这个顺序取：

1. `~/.dsh-qqbot/workspace/mc/target.json` 里的 `{ "sessionId": "session-..." }`
2. 插件配置里的 `targetSessionId`

每次投递前都会重读，所以换会话只要改这一个文件，插件不用重装。会话不在进程里（已关闭或换了新会话）时，插件记一条 warn 然后丢掉这条消息，不会缓存补发。

## 配置

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `mode` | `chat` | `chat` 回公屏，`whisper` 回给最后说话的那个人 |
| `allowNames` | `["asIrPt"]` | 只转这些玩家说的话 |
| `pollMs` | `1500` | 轮询间隔，最小 300 |
| `logFile` | `~/.dsh-qqbot/workspace/mc/xym_chat.log` | 要盯的聊天日志 |
| `inboxFile` | `~/.dsh-qqbot/workspace/mc/xym_inbox.txt` | 回灌命令写到这里 |
| `targetSessionId` | 空 | 兜底会话 id，`target.json` 优先 |

## 限制

- 两边都靠文件，服务端关着、bot 没上线时什么都收不到。
- 拍点式的行匹配：同一个玩家连发多行按写入顺序逐条处理，不合并。
- 插件启用前的旧日志会被跳过，不倒灌。
- 会话不在了就丢消息，不补发。
- 不直接 import dsh 之外的包：`@deepseek-ai/schemastery` 声明成 peerDependency 才解析得到。
