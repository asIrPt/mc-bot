import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

// 不静态 import 任何 @deepseek-ai/* 包。
// 静态 import 一旦解析失败，整个模块加载就废掉，插件会"装着但不动"——
// 今天中午就栽在这上面（表格里显示已启用，消息一条都没进来）。


// 等价于 @deepseek-ai/dsh-llm 的 createUserMessage：带稳定 id 的 user 消息，深冻结后发布。
// 不直接 import 那个包——本地目录安装的 bundle 解析不到 dsh 安装里的包。
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

function createUserMessage(input) {
  return deepFreeze({
    ...structuredClone(input),
    id: randomUUID(),
    role: 'user',
  })
}

export const name = 'mc-chat-bridge'
export const inject = ['agents']

const MC_DIR = path.join(os.homedir(), '.dsh-qqbot', 'workspace', 'mc')

// 自带的日志：DSH 的日志文件我这边看不到，只好自己落一份，
// 出问题时能直接看出"它到底有没有在跑"。
const BRIDGE_LOG = path.join(MC_DIR, 'bridge.log')
function trace(msg) {
  try {
    fs.appendFileSync(BRIDGE_LOG, `${new Date().toISOString()} ${msg}\n`, 'utf8')
  } catch { /* 写不了就算了 */ }
}
const DEFAULT_LOG = path.join(MC_DIR, 'xym_chat.log')
const DEFAULT_INBOX = path.join(MC_DIR, 'xym_inbox.txt')
const TARGET_FILE = path.join(MC_DIR, 'target.json')

export function apply(ctx, config = {}) {
  const logger = ctx.logger ?? console

  // 本机覆盖：仓库里的配置是占位符，各人自己的名字写在这里，不进仓库
  let localConfig = {}
  try {
    const text = fs.readFileSync(path.join(MC_DIR, 'bridge.config.json'), 'utf8').replace(/^\uFEFF/, '').trim()
    localConfig = JSON.parse(text)
  } catch { /* 没有这份文件就用仓库里的值 */ }
  const cfg = { ...config, ...localConfig }

  const logFile = cfg.logFile || DEFAULT_LOG
  const inboxFile = cfg.inboxFile || DEFAULT_INBOX
  const allowNames = Array.isArray(cfg.allowNames) && cfg.allowNames.length
    ? cfg.allowNames
    : ['YourPlayerName']
  const fallbackSessionId = cfg.targetSessionId || ''
  const pollMs = Math.max(300, Number(cfg.pollMs) || 1500)
  // chat：回答念到公屏（「说 xxx」）；whisper：回给对方（「私聊 名字 xxx」）
  const mode = cfg.mode === 'whisper' ? 'whisper' : 'chat'

  let offset = 0
  let carry = ''

  // 游戏里问的那句话，等着这一轮的回答回灌到聊天框
  let pendingReply = false
  let pendingAt = 0
  let lastSender = ''
  const REPLY_TTL_MS = 5 * 60 * 1000

  // target.json 优先，方便换会话后随时改；读不到再退回行配置
  function targetSessionId() {
    try {
      // 去掉 BOM：PowerShell 写出来的文件常带 U+FEFF，JSON.parse 会被它噎住
      const text = fs.readFileSync(TARGET_FILE, 'utf8').replace(/^\uFEFF/, '').trim()
      const raw = JSON.parse(text)
      if (raw && typeof raw.sessionId === 'string' && raw.sessionId) return raw.sessionId
    } catch { /* 没有就退回配置 */ }
    return fallbackSessionId
  }

  function inject(text) {
    const sessionId = targetSessionId()
    if (!sessionId) {
      logger.warn('[mc-chat] 没有目标会话 id（target.json 和 config 都空）'); trace('miss: 没有会话 id')
      return
    }
    const agent = ctx.agents.get(sessionId)
    if (!agent) {
      logger.warn(`[mc-chat] 会话不在进程里，丢弃：${sessionId}`)
      trace(`miss: 会话不在进程里 ${sessionId}`)
      return
    }
    try {
      agent.followup(createUserMessage({
        content: [{ type: 'text', text }],
        source: { kind: 'user' },
      }))
      pendingReply = true
      pendingAt = Date.now()
      logger.info(`[mc-chat] → ${text.slice(0, 160)}`)
      trace(`in : ${text.slice(0, 120)}`)
    } catch (err) {
      logger.warn(`[mc-chat] 投递失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  function tick() {
    let size
    try {
      size = fs.statSync(logFile).size
    } catch {
      return
    }
    if (size < offset) { offset = 0; carry = '' }   // 文件被清空或轮转
    if (size === offset) return

    const buf = Buffer.alloc(size - offset)
    const fd = fs.openSync(logFile, 'r')
    try {
      fs.readSync(fd, buf, 0, buf.length, offset)
    } finally {
      fs.closeSync(fd)
    }
    offset = size

    const lines = (carry + buf.toString('utf8')).split('\n')
    carry = lines.pop() ?? ''
    for (const raw of lines) {
      const line = raw.trim()
      if (!line) continue
      const m = /^([A-Za-z0-9_]{1,16}):\s*(.+)$/.exec(line)
      if (!m) continue
      const who = m[1]
      const text = m[2].trim()
      if (!allowNames.includes(who)) continue
      if (!text) continue
      if (text.startsWith('<<') || text.startsWith('/') || text.startsWith('!')) continue
      lastSender = who
      inject(`[MC 聊天] ${who}: ${text}`)
    }
  }

  // 只读插件启用之后的新行，不把旧聊天倒灌进来
  try {
    offset = fs.statSync(logFile).size
  } catch {
    offset = 0
  }

  // ---- 出站：这一轮的回答写成「说 xxx」丢进 mine.js 的收件箱，由它说进聊天框 ----
  function textOf(content) {
    if (!Array.isArray(content)) return ''
    return content
      .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n')
      .trim()
  }

  function speakBack(text) {
    const flat = text
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/\*\*|__/g, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*#{1,6}\s+/gm, '')
      .replace(/\s*\n\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (!flat) return
    const spoken = flat.length > 220 ? `${flat.slice(0, 219)}…` : flat
    const line = mode === 'whisper' && lastSender ? `私聊 ${lastSender} ${spoken}` : `说 ${spoken}`
    try {
      fs.appendFileSync(inboxFile, `${line}\n`, 'utf8')
      logger.info(`[mc-chat] ← ${line.slice(0, 160)}`)
    } catch (err) {
      logger.warn(`[mc-chat] 回灌失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  ctx.on('session/event', (session, event) => {
    try {
      if (!event || event.type !== 'assistant/message') return
      const sessionId = session?.id ?? session?.sessionId
      if (!sessionId || sessionId !== targetSessionId()) return
      if (!pendingReply) return
      const text = textOf(event.data?.message?.content)
      if (!text) return
      pendingReply = false
      speakBack(text)
    } catch (err) {
      logger.warn(`[mc-chat] session/event: ${err instanceof Error ? err.message : String(err)}`)
    }
  })

  let lastBeat = 0
  const timer = setInterval(() => {
    if (Date.now() - lastBeat > 60000) {
      lastBeat = Date.now()
      trace(`beat: offset=${offset} pending=${pendingReply}`)
    }
    try {
      if (pendingReply && Date.now() - pendingAt > REPLY_TTL_MS) pendingReply = false
      tick()
    } catch (err) {
      logger.warn(`[mc-chat] tick: ${err instanceof Error ? err.message : String(err)}`)
    }
  }, pollMs)

  ctx.effect(() => () => clearInterval(timer))
  logger.info(`[mc-chat] 盯 ${logFile}（会话 ${fallbackSessionId || 'target.json'}）`)
  trace(`boot: 开始盯 ${logFile}`)
}


