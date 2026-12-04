# MC 聊天桥

把 Minecraft 里的聊天和 DSH 会话接起来，双向。

- **进**：游戏里的 bot 把你说的每句话写进 `xym_chat.log`，插件增量读，转成会话消息。
- **出**：会话答完这一轮，插件写「说 xxx」/「私聊 名字 xxx」进 `xym_inbox.txt`，bot 念进聊天框或私发出去。

## 装完之后照着做（三步）

**第一步：装插件。**
Plugin Manager → 添加插件 → 填 `github:asIrPt/mc-bot#v1.0.1`。装完它会自己把 bot 下到 `~/.dsh-qqbot/workspace/mc/bot/`，并装好依赖。这一步不用你做任何事，等日志里出现「deps: 装好了」就行。

**第二步：跑向导。**
打开终端，进那个目录：

```
cd %USERPROFILE%\.dsh-qqbot\workspace\mc\bot
node setup.mjs
```

它会依次问你：服务器地址、端口、进游戏的名字、登录方式、听公屏还是私信、**你自己的游戏 ID**、**这次会话的 id**。答完，三份配置全写好了（`bot.config.json`、`bridge.config.json`、`target.json`）。

会话 id 在 `%USERPROFILE%\.dsh\sessions\` 下面，那些 `session-` 开头的文件夹名就是。

**第三步：起 bot。**

```
node bridge-bot.mjs
```

看到 `[mc] 进去了：<名字> @ <地址>` 就通了。然后在游戏里说句话，它应该会出现在你的 DSH 会话里，长这样：`[MC 聊天] 你的名字: 你说的话`。

---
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
