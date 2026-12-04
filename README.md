# MC 聊天桥

把 Minecraft 里的聊天和 DSH 会话接起来，双向。

- **进**：游戏里的 bot 把你说的每句话写进 `xym_chat.log`，插件增量读，转成会话消息。
- **出**：会话答完这一轮，插件写「说 xxx」/「私聊 名字 xxx」进 `xym_inbox.txt`，bot 念进聊天框或私发出去。

---

## 三步装完（1.0 起）

1. **装插件**：Plugin Manager →「添加插件」→ 填 `github:asIrPt/mc-bot#v1.0.0`。
2. **装插件之后它会自己把 bot 拉下来**：第一次启动时下载 `bridge-bot.mjs` 和 `setup.mjs` 到 `~/.dsh-qqbot/workspace/mc/bot/`，并尝试装 `mineflayer`。国内直连不通时会自动走 `gh-proxy`。装依赖需要机器上有 `npm`、`pnpm` 或 `yarn`；一个都没有的话，日志里会留一句让你手动装。
3. **填两样东西**：`mc/bridge.config.json` 写你的游戏 ID，`mc/target.json` 写会话 id，然后 `node setup.mjs` 起一次、`node bridge-bot.mjs`，或者把 `autoStart` 打开让插件自己起。

想看细节，往下读。

---
## 装之前，你需要有

1. **DSH**（桌面版或 CLI 版都行）。
2. **Node.js 18+**（跑 bot 用）。
3. **一个能进服的 MC 账号**：离线服随便起个名字；正版服要有微软账号（见下面「正版服」）。

---

## 五步装完

### 第 1 步：装插件

Plugin Manager →「添加插件」→ 填：

```
github:asIrPt/mc-bot#main
```

装完列表里会出现 **MC 聊天桥**。这一步只是让 DSH 认得这个插件，它此时还不会动——因为还没有日志文件可读。

### 第 2 步：准备 bot 的运行目录

随便找一个空文件夹，在那里：

```powershell
npm i mineflayer mineflayer-pathfinder
```

然后把仓库里的两个文件拷进去：

- `bot/bridge-bot.mjs`
- `bot/setup.mjs`

### 第 3 步：跑 `node setup.mjs` 回答几个问题

它会建好 `~/.dsh-qqbot/workspace/mc/`（Windows 是 `%USERPROFILE%\.dsh-qqbot\workspace\mc\`），补上两张空文件，然后问你：

| 问题 | 怎么答 |
| --- | --- |
| 服务器地址 | 填 IP 或域名，本地服就回车（默认 `127.0.0.1`） |
| 端口 | 默认 25565，回车 |
| 进游戏用的名字 | 离线服随便起；正版服填你账号的邮箱 |
| 登录方式 | 离线服填 `offline`；正版服填 `microsoft` |
| 听哪种 | `chat` / `whisper` / `both`，公开服建议 `whisper` |
| 会话 id | 见下一节，**这一步不填也能装，但回答送不回来** |

### 第 4 步：会话 id 在哪找

两个办法，任选：

**办法一：看文件夹名。** 打开

```
%USERPROFILE%\.dsh\sessions\
```

里面按工作区分组，每组下面有一堆 `session-<一串 uuid>` 的文件夹。**文件夹名就是会话 id**。挑你正在用的那个（最新的），整段复制，例如 `session-1a2b3c4d-5e6f-7890-abcd-ef1234567890`。

**办法二：看地址栏。** DSH 网页版地址里带 `session-` 开头的那一段。

拿到之后：

- 用 `setup.mjs` 时直接填；
- 或者手写 `%USERPROFILE%\.dsh-qqbot\workspace\mc\target.json`：

```json
{ "sessionId": "session-你的那串" }
```

这个文件**每次投递前都会重读**，所以换会话只要改它，不用重装插件、不用重启 DSH。

### 第 5 步：起服务端，进游戏

```powershell
node bridge-bot.mjs
```

看到 `进去了：<名字> @ ip:port（听 both）` 就通了。然后在游戏聊天框里打一句话——它应该会作为一条新消息出现在你的 DSH 会话里，长得像：

```
[MC 聊天] 你的名字: 你说的话
```

---

## 正版服怎么登

`setup.mjs` 里登录方式选 `microsoft`、用户名填**账号邮箱**，第一次跑 `node bridge-bot.mjs` 时会在控制台打印一个设备码和链接：

1. 用手机或浏览器打开那个链接；
2. 输入设备码；
3. 用你的微软账号登录、授权。

令牌会缓存在 `%USERPROFILE%\.dsh-qqbot\workspace\mc\profiles\` 下，第二次起不用再登。

注意：**正版服还要过它自己的门槛** —— 白名单、验证码、新号 `/msg` 的等级或时长限制，这些插件管不了，得你在服务器那边先解决。

---

## 跟随

bot 默认跟着**主人**走：站到主人那一边的侧后方，离得远了才追。

主人从哪来，按这个顺序取：

1. `MC_OWNER` 环境变量
2. `bot.config.json` 里的 `owner`
3. 空的——那就跟场上最近的人

`setup.mjs` 会问这一项。关掉跟随：环境变量 `MC_FOLLOW=0`。

跟随只走路，不挖方块（`canDig = false`），不会把人家的地形拆了。

## bot 会什么

收件箱里一行一条，认这些：

| 写这行 | 它就 |
| --- | --- |
| `说 内容` | 念到公屏 |
| `私聊 名字 内容` | 私发给那个人 |
| `跟 名字` / `跟` | 跟指定的人 / 跟主人 |
| `跟谁` | 报一下现在跟着谁 |
| `别跟` / `停` | 停下 |
| `来 名字` | 走到那个人旁边 |
| `状态` | 报坐标、血、饱食度、场上有谁 |
| `地图` 或 `看清` | 把周围 13×13 读成一张字符图 |
| `捡` | 把 8 格内的掉落物捡了 |
| `挖` | 挖准星前面那一块 |

跟随是自动的，不用发命令。

## 两种模式

| 模式 | 听什么 | 怎么回 |
| --- | --- | --- |
| `chat`（默认） | 公屏 | 插件写「说 xxx」，bot 念到公屏 |
| `whisper` | 私信 | 插件写「私聊 名字 xxx」，bot 私发给那个人 |

公开服建议 `whisper`：公屏所有人都看得见，一个 bot 每句都答很容易被注意到。

---

## 自己的名字写在哪儿

仓库里的 `allowNames` 是占位符 `YourPlayerName`，各人的游戏 ID 不要改仓库文件，写在这一份里：

`~/.dsh-qqbot/workspace/mc/bridge.config.json`

```json
{ "allowNames": ["你的游戏ID"] }
```

这份文件不放进仓库。插件启动时读它，里面的字段会盖掉 `cordis.patch.yml` 里的同名项；`mode`、`pollMs` 也可以写在这里。

改完要重新装一次插件（或者重启 DSH）才生效。

## 常见报错对照

| 现象 | 原因 | 怎么修 |
| --- | --- | --- |
| 插件装不上，提示 `ERR_PNPM_GIT_RESOLVE_FAILED` | 这台机器没装 git | 装 Git for Windows，或改用本地目录安装 |
| 装上了、插件显示已启用，但消息一条都不进来 | `target.json` 带 UTF-8 BOM，`JSON.parse` 直接失败，插件以为没有会话 id | 用不带 BOM 的方式重写；0.2.1 起插件自己会剥掉 BOM |
| 装上了但会话里收不到任何东西 | 没填会话 id，或填的不是当前在用的那个 | 看插件的 warn 日志；重写 `target.json` |
| 收不到东西，日志也是空的 | bot 没上线 / 服务端没开 | 先看 `bridge-bot.mjs` 的输出 |
| 有 `[MC 聊天]` 消息，但游戏里没人说话 | bot 没被重启，用的是旧版 `mine.js` | 重启 bot 进程 |
| 游戏里看到 `说 xxx` 但没念出来 | bot 不认识 `说` 命令，或版本太旧 | 用仓库里的 `bot/bridge-bot.mjs` |
| `Failed to verify username` | 离线服用了非 ASCII 名字，或正版服没登录 | 换 ASCII 名字，或走设备码登录 |
| 正版服登录后立刻被踢 | 服务器有正版验证以外的门槛 | 白名单、验证码、等级限制，得在服里解决 |

---

## 配置项

插件配置在 `cordis.patch.yml` 的 `config` 里（Host-only 插件没有图形设置页）：

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `mode` | `chat` | `chat` 回公屏，`whisper` 回给最后说话的人 |
| `allowNames` | `["YourPlayerName"]` | 只转这些玩家说的话；**改成你自己的游戏 ID** |
| `pollMs` | `1500` | 轮询间隔，最小 300 |
| `logFile` | `~/.dsh-qqbot/workspace/mc/xym_chat.log` | 要盯的聊天日志 |
| `inboxFile` | `~/.dsh-qqbot/workspace/mc/xym_inbox.txt` | 回灌命令写到这里 |
| `targetSessionId` | 空 | 兜底会话 id，`target.json` 优先 |

改完 `index.js` 或配置后，**要重新装一次插件**才会加载新代码（跟本地目录安装一样）。

---

## 限制

- 两边都靠文件，服务端关着、bot 没上线时什么都收不到。
- 出站只在「游戏里刚问过一句、五分钟内」触发一次，避免在别处聊天时往游戏里刷屏；写进聊天框前会去掉 markdown 记号并截到 220 字。
- 会话不在了就丢消息，不补发。
- 插件启用前的旧日志会被跳过，不倒灌。

---

## 自己写 bot 的话

插件只管 DSH 这一侧。对端要做的就两件事：**把听到的写进日志**、**把收件箱里的念出来**——`bot/bridge-bot.mjs` 是现成的实现，一百来行，看着改就行。

## 许可证

MIT。
