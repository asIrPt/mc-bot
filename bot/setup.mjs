// 一次性配置脚本：把要填的东西问一遍，之后 bot 直接读生成的文件。
//
//   node setup.mjs
//
// 会做四件事：
//   1. 建好 ~/.dsh-qqbot/workspace/mc/，补上两张空文件
//   2. 问你要连哪个服务器、用什么名字、听公屏还是私信
//   3. 问这次要投递到哪个 DSH 会话，写进 target.json
//   4. 写一份 bot.config.json，bridge-bot.mjs 启动时自动读

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline/promises'
import { stdin, stdout } from 'node:process'

const MC_DIR = path.join(os.homedir(), '.dsh-qqbot', 'workspace', 'mc')
const CONFIG = path.join(MC_DIR, 'bot.config.json')
const BRIDGE = path.join(MC_DIR, 'bridge.config.json')
const TARGET = path.join(MC_DIR, 'target.json')

const rl = readline.createInterface({ input: stdin, output: stdout })

async function ask(question, fallback) {
  const hint = fallback ? `（默认 ${fallback}）` : ''
  const answer = (await rl.question(`${question}${hint}：`)).trim()
  return answer || fallback || ''
}

async function main() {
  fs.mkdirSync(MC_DIR, { recursive: true })
  for (const name of ['xym_chat.log', 'xym_inbox.txt']) {
    const file = path.join(MC_DIR, name)
    if (!fs.existsSync(file)) fs.writeFileSync(file, '', 'utf8')
  }

  console.log('\n—— 先配 bot ——')
  const host = await ask('服务器地址', '127.0.0.1')
  const port = Number(await ask('端口', '25565'))
  const name = await ask('进游戏用的名字', 'BridgeBot')
  const auth = (await ask('登录方式 offline / microsoft', 'offline')).toLowerCase()
  const email = auth === 'microsoft' ? await ask('微软账号邮箱') : ''
  const listen = (await ask('听哪种 chat / whisper / both', 'both')).toLowerCase()
  const owner = await ask('跟谁走（你的游戏 ID，留空就跟最近的人）')

  console.log('\n—— 再配回话往哪儿投 ——')
  console.log('会话 id 在 DSH 网页地址栏里，是 session- 开头那一段。')
  const sessionId = await ask('会话 id')

  fs.writeFileSync(CONFIG, JSON.stringify({
    host, port, name, auth,
    ...(email ? { email } : {}),
    listen,
    ...(owner ? { owner } : {}),
  }, null, 2) + '\n', 'utf8')

  // 顺手把插件那一侧的配置也写了：只转主人说的话
  if (owner) {
    fs.writeFileSync(BRIDGE, JSON.stringify({ allowNames: [owner] }, null, 2) + '\n', 'utf8')
  } else {
    console.log('没填游戏 ID，插件那边不会转发任何人的话。之后补 bridge.config.json 里的 allowNames。')
  }

  if (sessionId) {
    fs.writeFileSync(TARGET, JSON.stringify({ sessionId }, null, 2) + '\n', 'utf8')
  } else {
    console.log('没填会话 id，暂时收不到回答。之后把 target.json 里的 sessionId 补上就行。')
  }

  console.log(`\n写好了：\n  ${CONFIG}\n  ${TARGET}`)
  console.log('\n下一步：')
  console.log('  1. npm i mineflayer mineflayer-pathfinder')
  console.log('  2. node bridge-bot.mjs')
  console.log('  3. 起服务端，进游戏说话')
  rl.close()
}

main().catch((err) => {
  console.error('配到一半出错了：' + err.message)
  rl.close()
  process.exit(1)
})
