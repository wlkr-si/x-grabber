const PHOTO = /^https:\/\/pbs\.twimg\.com\/media\/([A-Za-z0-9_-]{1,64})\?format=(jpg|png|webp)&name=orig$/
const LIMIT = 100
const waiting = new Map()
let jobs = 0
let awake

chrome.downloads.onChanged.addListener(delta => {
  if (delta.state) waiting.get(delta.id)?.()
})

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'xgrabber-save' || !trusted(port.sender)) return port.disconnect()
  port.onMessage.addListener(message => {
    const job = read(message)
    if (job) run(job, port)
    else tell(port, {type: 'done'})
  })
})

function trusted(sender) {
  return sender?.id === chrome.runtime.id && sender.tab !== undefined && sender.url?.startsWith('https://x.com/')
}

function read(message) {
  const {handle, postId, total, photos} = message ?? {}
  if (typeof handle !== 'string' || !/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null
  if (typeof postId !== 'string' || !/^\d{1,20}$/.test(postId)) return null
  if (!Number.isInteger(total) || total < 1 || total > LIMIT) return null
  if (!Array.isArray(photos) || !photos.length || photos.length > total) return null
  const seen = new Set()
  const list = []
  for (const photo of photos) {
    const index = photo?.index
    const match = typeof photo?.url === 'string' && PHOTO.exec(photo.url)
    if (!match || !Number.isInteger(index) || index < 1 || index > total || seen.has(index)) return null
    seen.add(index)
    list.push({index, id: match[1], format: match[2]})
  }
  const width = Math.max(2, String(total).length)
  return {folder: `X Grabber/${handle} ${postId}`, width, photos: list}
}

async function run(job, port) {
  jobs += 1
  awake ??= setInterval(() => chrome.runtime.getPlatformInfo(), 20000)
  await Promise.all(job.photos.map(async photo => {
    const name = `${job.folder}/${String(photo.index).padStart(job.width, '0')}`
    if (await save(photo, name)) tell(port, {type: 'saved', index: photo.index})
  }))
  tell(port, {type: 'done'})
  jobs -= 1
  if (!jobs) awake = clearInterval(awake)
}

async function save({id, format}, name) {
  const formats = format === 'webp' ? ['jpg', 'png', 'webp'] : [format]
  for (const [position, type] of formats.entries()) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await download(`https://pbs.twimg.com/media/${id}?format=${type}&name=orig`, `${name}.${type}`)
      if (result === 'complete') return true
      if (result === 'USER_CANCELED') return false
      if (result === 'SERVER_BAD_CONTENT' && position < formats.length - 1) break
    }
  }
  return false
}

async function download(url, filename) {
  let id
  try {
    id = await chrome.downloads.download({url, filename, saveAs: false, conflictAction: 'uniquify'})
  } catch {
    return 'refused'
  }
  const item = await settled(id)
  if (item?.state === 'complete' && item.fileSize > 0 && item.mime.startsWith('image/')) return 'complete'
  if (item?.state === 'complete') await chrome.downloads.removeFile(id).catch(() => {})
  else if (item?.error !== 'USER_CANCELED') await chrome.downloads.cancel(id).catch(() => {})
  return item?.error ?? 'empty'
}

function settled(id) {
  return new Promise(resolve => {
    const check = async () => {
      const [item] = await chrome.downloads.search({id})
      if (item?.state === 'in_progress') return
      waiting.delete(id)
      resolve(item)
    }
    waiting.set(id, check)
    check()
  })
}

function tell(port, message) {
  try {
    port.postMessage(message)
  } catch {}
}
