// 一个最小的 mineflayer 桥 bot —— 插件那一侧只认两个文件，这里负责把它们和服务器连起来。
//
//   场上听到的话  ──写进 xym_chat.log──▶  插件  ──▶  DSH 会话
//   会话的回答    ◀──插件写 xym_inbox.txt──  「说 xxx」/「私聊 名字 xxx」
//
// 环境变量：
//   MC_HOST      服务器地址，默认 127.0.0.1
//   MC_PORT      端口，默认 25565
//   MC_NAME      进游戏的名字，默认 BridgeBot
//   MC_AUTH      offline（默认）或 microsoft
//   MC_PASSWORD  微软登录用：账号邮箱（第一次会打印设备码，去浏览器里登一次）
//   MC_VERSION   协议版本，默认自动探测
//   MC_LISTEN    听哪种：chat / whisper / both（默认 both）
//   MC_OWNER     跟谁走，默认取 bot.config.json 里的 owner；都没有就跟最近的人
//   MC_FOLLOW    0 关掉跟随（默认开）
//
// 装了插件之后，这里只需要做两件事：把听到的写进日志，把收件箱里的念出来。

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import mineflayer from 'mineflayer'
import { pathfinder, Movements, goals } from 'mineflayer-pathfinder'

const MC_DIR = path.join(os.homedir(), '.dsh-qqbot', 'workspace', 'mc')
const CHATLOG = path.join(MC_DIR, 'xym_chat.log')
const INBOX = path.join(MC_DIR, 'xym_inbox.txt')
const CONFIG_FILE = path.join(MC_DIR, 'bot.config.json')

// 先读 setup.mjs 生成的那份配置，环境变量可以再盖一遍
function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))
  } catch {
    return {}
  }
}
const cfg = loadConfig()

const HOST = process.env.MC_HOST || cfg.host || '127.0.0.1'
const PORT = Number(process.env.MC_PORT || cfg.port || 25565)
const NAME = process.env.MC_NAME || cfg.name || 'BridgeBot'
const AUTH = process.env.MC_AUTH || cfg.auth || 'offline'
const PASSWORD = process.env.MC_PASSWORD || cfg.email || ''
const VERSION = process.env.MC_VERSION || false
const LISTEN = process.env.MC_LISTEN || cfg.listen || 'both'
const OWNER = process.env.MC_OWNER || cfg.owner || ''
const FOLLOW = (process.env.MC_FOLLOW ?? cfg.follow ?? '1') !== '0'
const SIDE = process.env.MC_SIDE || cfg.side || 'left'
const SIDE_DIST = Number(process.env.MC_SIDE_DIST || cfg.sideDist || 2)

const bot = mineflayer.createBot({
  host: HOST,
  port: PORT,
  username: NAME,
  auth: AUTH,
  version: VERSION,
  hideErrors: true,
  // 微软登录：用户名填邮箱，令牌缓存在 profiles/ 里，第二次起不用再登
  ...(AUTH === 'microsoft'
    ? { password: PASSWORD, profilesFolder: path.join(MC_DIR, 'profiles') }
    : {}),
})

function record(who, text, kind) {
  fs.appendFileSync(CHATLOG, `${who}: ${text}\n`, 'utf8')
  console.log(`[${kind}] ${who}: ${text}`)
}

bot.on('chat', (username, message) => {
  if (username === bot.username) return
  if (LISTEN === 'whisper') return
  record(username, message, 'chat')
})

bot.on('whisper', (username, message) => {
  if (username === bot.username) return
  if (LISTEN === 'chat') return
  record(username, message, 'whisper')
})

bot.once('spawn', () => {
  console.log(`进去了：${bot.username} @ ${HOST}:${PORT}（听 ${LISTEN}）`)
  if (!fs.existsSync(INBOX)) fs.writeFileSync(INBOX, '', 'utf8')
  startInbox()
})

bot.on('kicked', (r) => console.log('被踢了：' + JSON.stringify(r)))
bot.on('error', (e) => console.log('出错：' + e.message))
bot.on('end', (r) => console.log('断开了：' + r))

// ---- 收件箱：只读新增的字节，一行一条 ----
let offset = 0

function startInbox() {
  try {
    offset = fs.statSync(INBOX).size
  } catch {
    offset = 0
  }
  setInterval(() => {
    let size
    try {
      size = fs.statSync(INBOX).size
    } catch {
      return
    }
    if (size <= offset) return
    const fd = fs.openSync(INBOX, 'r')
    const buf = Buffer.alloc(size - offset)
    try {
      fs.readSync(fd, buf, 0, buf.length, offset)
    } finally {
      fs.closeSync(fd)
    }
    offset = size
    for (const raw of buf.toString('utf8').split('\n')) handle(raw.trim())
  }, 700)
}

function handle(line) {
  if (!line) return
  let m
  // 说话
  if ((m = /^私聊\s+(\S+)\s+([\s\S]+)$/.exec(line))) return speak(m[2], m[1])
  if ((m = /^说\s*([\s\S]+)$/.exec(line))) return speak(m[1])
  // 走路
  if (line === '停') {
    try { bot.pathfinder.setGoal(null) } catch { /* 没在走 */ }
    following = ''
    return say('停了')
  }
  if ((m = /^跟\s*(\S+)$/.exec(line))) return follow(m[1])
  if (line === '跟') return follow(OWNER || nearestPlayer())
  if (line === '跟谁') return say(following ? `跟着 ${following}` : '现在没跟人')
  if (line === '别跟') {
    following = ''
    try { bot.pathfinder.setGoal(null) } catch { /* 没在走 */ }
    return say('不跟了')
  }
  if ((m = /^来\s*(\S*)$/.exec(line))) return comeTo(m[1] || OWNER || nearestPlayer())
  // 看
  if (line === '状态') return say(describeState())
  if (line === '地图' || line === '看清') return say(terrainMap())
  // 手
  if (line === '捡') return pickUp()
  if (line === '挖') return digFront()
}
function speak(text, to) {
  const clean = String(text).replace(/\s+/g, ' ').trim()
  if (!clean) return
  for (let i = 0; i < clean.length; i += 200) {
    const part = clean.slice(i, i + 200)
    if (to) bot.whisper(to, part)
    else bot.chat(part)
  }
}

// ───────────────────── 跟随 ─────────────────────
// 默认跟主人（MC_OWNER / bot.config.json 的 owner）；主人不在就跟最近的人。
bot.loadPlugin(pathfinder)

let following = ''

function nearestPlayer(except = '') {
  if (!bot.entity) return ''
  let best = ''
  let bestDist = Infinity
  for (const [name, p] of Object.entries(bot.players)) {
    if (name === bot.username || !p.entity || name === except) continue
    const d = bot.entity.position.distanceTo(p.entity.position)
    if (d < bestDist) { bestDist = d; best = name }
  }
  return best
}

function makeMovements() {
  const m = new Movements(bot)
  m.canDig = false          // 别乱挖人家的地
  m.allowParkour = true
  m.allowSprinting = true
  return m
}

/** 站到他那一边的侧后方：不挡路，也不贴脸 */
function sideSpot(p) {
  const e = p.entity
  const yaw = e.yaw
  const right = { x: Math.cos(yaw), z: -Math.sin(yaw) }
  const fwd = { x: -Math.sin(yaw), z: -Math.cos(yaw) }
  const s = SIDE === 'left' ? -1 : 1
  return e.position.offset(right.x * SIDE_DIST * s - fwd.x * 2, 0, right.z * SIDE_DIST * s - fwd.z * 2)
}

function follow(name) {
  if (!name) return false
  const p = bot.players[name]
  if (!p || !p.entity) return false
  following = name
  bot.pathfinder.setMovements(makeMovements())
  const spot = sideSpot(p)
  bot.pathfinder.setGoal(new goals.GoalNear(spot.x, spot.y, spot.z, 0.6))
  console.log(`[follow] 跟着 ${name}`)
  return true
}

if (FOLLOW) {
  setInterval(() => {
    if (!bot.entity) return
    if (!following) {
      if (!follow(OWNER)) { const n = nearestPlayer(); if (n) follow(n) }
      return
    }
    let p = bot.players[following]
    if (!p || !p.entity) {
      // 跟的人不在了，换主人，再换最近的
      if (!follow(OWNER)) { const n = nearestPlayer(following); if (n) follow(n) }
      return
    }
    const spot = sideSpot(p)
    if (bot.entity.position.distanceTo(spot) > 1.5) {
      bot.pathfinder.setGoal(new goals.GoalNear(spot.x, spot.y, spot.z, 0.8))
    }
  }, 900)
}

// ───────────────────── 会看、会走、会动手 ─────────────────────

function say(text) {
  speak(text)
}

function describeState() {
  if (!bot.entity) return '还没进去'
  const p = bot.entity.position.floored()
  return JSON.stringify({
    pos: [p.x, p.y, p.z],
    health: bot.health,
    food: bot.food,
    mode: bot.game.gameMode,
    players: Object.keys(bot.players).filter((n) => n !== bot.username),
  })
}

/** 周围读成一张图：R 格内，一个字符一种东西 */
function terrainMap() {
  if (!bot.entity) return '还没进去'
  const p = bot.entity.position.floored()
  const R = 6
  const SYM = [
    [/water|ice/, '~'], [/lava/, '!'], [/log|wood/, 'I'], [/leaves/, '*'],
    [/grass_block|dirt|podzol|mycelium/, '.'], [/sand|gravel|clay/, ':'],
    [/chest|barrel/, 'C'], [/door|gate|trapdoor/, 'D'], [/torch|lantern/, 'i'],
    [/stone|deepslate|cobble|ore|andesite|diorite|granite/, '#'], [/snow/, 'x'],
    [/flower|tall_grass|fern/, '"'],
  ]
  const rows = []
  for (let dz = -R; dz <= R; dz++) {
    let row = ''
    for (let dx = -R; dx <= R; dx++) {
      if (dx === 0 && dz === 0) { row += '@'; continue }
      let top = null
      for (let dy = 4; dy >= -12; dy--) {
        const b = bot.blockAt(p.offset(dx, dy, dz))
        if (b && b.boundingBox !== 'empty') { top = b; break }
      }
      if (!top) { row += ' '; continue }
      let ch = ' '
      for (const [re, sym] of SYM) if (re.test(top.name)) { ch = sym; break }
      row += ch === ' ' ? '#' : ch
    }
    rows.push(row)
  }
  return rows.join('\n')
}

/** 把附近掉落物捡了 */
async function pickUp() {
  if (!bot.entity) return
  const items = Object.values(bot.entities).filter(
    (e) => e && e.name === 'item' && e.position && bot.entity.position.distanceTo(e.position) < 8,
  )
  if (!items.length) return say('附近没东西捡')
  say(`去捡 ${items.length} 个`)
  for (const it of items) {
    try {
      await bot.pathfinder.goto(new goals.GoalNear(it.position.x, it.position.y, it.position.z, 0.6))
    } catch { /* 捡不到就算了 */ }
  }
  say('捡完了')
}

/** 挖准星前面那一块 */
async function digFront() {
  if (!bot.entity) return
  const block = bot.blockAtCursor(5)
  if (!block || block.name === 'air') return say('前面没有方块')
  try {
    await bot.dig(block)
    say(`挖了 ${block.name}`)
  } catch (e) {
    say('挖不动：' + e.message)
  }
}

/** 走到某人那儿 */
function comeTo(name) {
  if (!name) return say('不知道去找谁')
  const p = bot.players[name]
  if (!p || !p.entity) return say(`没看见 ${name}`)
  bot.pathfinder.setMovements(makeMovements())
  const t = p.entity.position
  bot.pathfinder.setGoal(new goals.GoalNear(t.x, t.y, t.z, 1.5))
  say(`过去了：${name}`)
}