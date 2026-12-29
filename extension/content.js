(() => {
  const STATUS = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,20})(\/analytics|\/quotes|\/photo\/(\d{1,3}))?\/?$/
  const ACTIONS = '[data-engagement-action="reply"], [data-engagement-action="like"], [data-testid="reply"], [data-testid="like"], [data-testid="unlike"]'
  const EVENTS = ['click', 'auxclick', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown', 'keypress', 'keyup']
  const GAP = 8
  const ICONS = {
    save: 'M12 3v11m-5-5 5 5 5-5M4 17v3h16v-3',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    zip: 'M3 4h18v4H3zM5 8v12h14V8m-9 4h4',
    done: 'm4 12.5 5 5L20 6.5',
    retry: 'M20 12a8 8 0 1 1-2.4-5.7M20 3v5h-5',
    failed: 'M12 4 2.5 20h19zM12 10v4m0 3v.01'
  }
  const states = new Map()
  const measured = new WeakMap()
  const dirty = new Set()
  let queued = false

  const path = link => link.host === location.host ? link.pathname : ''
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  const isText = element => element.hasAttribute('lang') || element.dataset.testid === 'tweetText'
  const isQuote = element => element.localName === 'article' || (element.localName !== 'a' && element.getAttribute('role') === 'link')
  const isEmbedded = element => Boolean(element.parentElement?.closest('article, [data-slot="embedded-tweet-frame"]'))
  const linksOf = article => [...article.querySelectorAll('a[href]')]
    .filter(link => link.closest('article') === article && !link.closest('[data-slot="embedded-tweet-frame"]'))

  function within(node, root, test) {
    for (let element = node.parentElement; element && element !== root; element = element.parentElement) {
      if (test(element)) return true
    }
    return false
  }

  function photoUrl(source) {
    let url
    try {
      url = new URL(source)
    } catch {
      return null
    }
    if (url.protocol !== 'https:' || url.host !== 'pbs.twimg.com') return null
    const match = /^\/media\/([A-Za-z0-9_-]{1,64})(?:\.(jpe?g|png|webp))?(?::\w+)?$/.exec(url.pathname)
    if (!match) return null
    const format = (url.searchParams.get('format') || match[2] || '').replace('jpeg', 'jpg')
    return /^(jpg|png|webp)$/.test(format) ? `https://pbs.twimg.com/media/${match[1]}?format=${format}&name=orig` : null
  }

  function authorOf(link) {
    const match = /^\/([A-Za-z0-9_]{1,15})\/?$/.exec(path(link))
    if (!match) return null
    const handle = match[1].toLowerCase()
    const named = link.textContent.trim().toLowerCase() === `@${handle}`
    return named || link.querySelector('img[src*="profile_images"]') ? handle : null
  }

  function tileImages(link, article) {
    for (let element = link; element && element !== article; element = element.parentElement) {
      if (element !== link && element.querySelectorAll('a[href*="/photo/"]').length > 1) break
      const images = [...element.querySelectorAll('img')].filter(image =>
        image.closest('article') === article &&
        !image.closest('[data-slot="embedded-tweet-frame"]') &&
        (image.closest('a') ?? link) === link)
      if (images.length) return images
    }
    return []
  }

  function ownId(article, links, found) {
    const only = list => {
      const ids = new Set(list.map(item => item.id))
      return ids.size === 1 ? [...ids][0] : null
    }
    if (only(found)) return only(found)
    const confirmed = only(found.filter(item => item.suffix)) ?? only(found.filter(item => item.link.querySelector('time')))
    if (confirmed || !found.length) return confirmed
    const body = [article.querySelector('[lang], [data-testid="tweetText"]'), links.find(link => path(link).includes('/photo/'))]
    const first = found[0]
    const inHeader = body.every(element => !element || first.link.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)
    return inHeader ? first.id : null
  }

  function readPost(article) {
    if (isEmbedded(article)) return null
    const links = linksOf(article)
    const outside = links.filter(link => !within(link, article, element => isText(element) || isQuote(element)))
    const author = outside.map(authorOf).find(Boolean)
    if (!author) return null
    const found = []
    for (const link of outside) {
      const match = STATUS.exec(path(link))
      if (match && !match[4] && match[1].toLowerCase() === author) found.push({link, handle: match[1], id: match[2], suffix: match[3]})
    }
    const postId = ownId(article, links, found)
    if (!postId) return null
    const slots = new Map()
    for (const link of links) {
      const match = STATUS.exec(path(link))
      if (!match?.[4] || match[1].toLowerCase() !== author || match[2] !== postId || link.querySelector('video')) continue
      const images = tileImages(link, article)
      const media = images.map(image => photoUrl(image.getAttribute('src'))).find(Boolean) ?? null
      if (!media && images.some(image => link.parentElement.contains(image) && image.getAttribute('src')?.includes('_video_thumb/'))) continue
      const n = Number(match[4])
      if (!slots.get(n)?.media) slots.set(n, {n, path: path(link), media})
    }
    return {postId, handle: found.find(item => item.id === postId).handle, slots: [...slots.values()].sort((a, b) => a.n - b.n)}
  }

  function actionRow(article) {
    return [...article.querySelectorAll('[role="group"]')]
      .filter(group => group.closest('article') === article && !within(group, article, isQuote) && group.querySelector(ACTIONS))
      .pop()
  }

  function stateFor(postId) {
    if (!states.has(postId)) states.set(postId, {save: {state: 'ready', list: [], failed: new Set()}, zip: {state: 'ready'}, copy: {state: 'ready'}})
    return states.get(postId)
  }

  function button(kind) {
    const element = document.createElement('button')
    element.type = 'button'
    element.dataset.xgrabber = kind
    const now = document.createElement('span')
    now.className = 'xg-now'
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    icon.setAttribute('viewBox', '0 0 24 24')
    icon.setAttribute('aria-hidden', 'true')
    icon.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'))
    const label = document.createElement('span')
    label.className = 'xg-label'
    const word = document.createElement('span')
    word.className = 'xg-word'
    const number = document.createElement('span')
    label.append(word, number)
    now.append(icon, label)
    element.append(now)
    return element
  }

  function reserve(element, iconed, plain) {
    while (element.children.length > 1) element.lastChild.remove()
    for (const [list, withIcon] of [[iconed, true], [plain, false]]) {
      for (const text of list) {
        const size = document.createElement('span')
        size.className = withIcon ? 'xg-size xg-iconed' : 'xg-size'
        size.setAttribute('aria-hidden', 'true')
        size.dataset.size = text
        element.append(size)
      }
    }
  }

  function show(element, state, icon, word, number, title) {
    element.dataset.state = state
    element.title = title
    element.setAttribute('aria-label', title)
    const picture = element.querySelector('svg')
    picture.classList.toggle('xg-none', !icon)
    if (icon && picture.firstChild.getAttribute('d') !== ICONS[icon]) picture.firstChild.setAttribute('d', ICONS[icon])
    const [first, second] = element.querySelector('.xg-label').children
    if (first.textContent !== word) first.textContent = word
    if (second.textContent !== number) second.textContent = number
  }

  const photos = count => `${count} ${count === 1 ? 'photo' : 'photos'}`

  function paintSave(element, save, count, from) {
    if (save.state === 'saving') {
      show(element, 'saving', 'save', '', `${save.done}/${save.total}`, `Saved ${save.done} of ${photos(save.total)} ${from}`)
    } else if (save.state === 'saved') {
      show(element, 'saved', 'done', 'Saved', '', `Saved ${photos(save.list.length)} ${from}. Save again`)
    } else if (save.state === 'partial') {
      const left = save.failed.size
      const missing = save.missing ? ` ${save.missing} never loaded.` : ''
      show(element, 'partial', 'retry', 'Retry ', String(left), `Retry ${photos(left)} ${from}. Saved ${save.list.length - left} of ${save.list.length}.${missing}`)
    } else {
      const hint = count > 1 ? '. Use ZIP if Chrome asks where to save each file.' : ''
      show(element, 'ready', 'save', 'Save ', String(count), `Save ${photos(count)} ${from}${hint}`)
    }
  }

  function paintZip(element, zip, count, from) {
    if (zip.state === 'zipping') {
      show(element, 'zipping', null, 'Zipping', '', `Zipping ${photos(count)} ${from}`)
    } else if (zip.state === 'started') {
      show(element, 'started', null, 'Started', '', `Requested one ZIP of ${photos(zip.count)} ${from}`)
    } else if (zip.state === 'failed') {
      show(element, 'failed', null, 'Failed', '', `Couldn’t include ${zip.failed} of ${photos(zip.count)} ${from}. Try ZIP again.`)
    } else {
      show(element, 'ready', 'zip', 'ZIP', '', `Download ${photos(count)} ${from} as one ZIP`)
    }
  }

  function paintCopy(element, copy, count, from) {
    if (copy.state === 'copying') {
      show(element, 'copying', null, 'Copying', '', `Copying ${photos(count)} ${from}`)
    } else if (copy.state === 'copied') {
      const images = copy.found - copy.linked
      if (!images) {
        const total = copy.found === copy.count ? '' : `${copy.found} of `
        show(element, 'copied', null, 'Links', '', `Copied ${copy.found === 1 ? 'a link' : 'links'} for ${total}${photos(copy.count)} ${from}`)
      } else if (images < copy.count) {
        const links = copy.linked ? ` plus ${copy.linked} ${copy.linked === 1 ? 'link' : 'links'}` : ''
        show(element, 'copied', null, '', `${images}/${copy.count}`, `Copied ${images} of ${copy.count} photos ${from}${links}`)
      } else {
        show(element, 'copied', null, 'Copied', '', `Copied ${photos(images)} ${from}`)
      }
    } else if (copy.state === 'failed') {
      show(element, 'failed', null, 'Failed', '', `Copy failed. Copy ${photos(count)} ${from}`)
    } else {
      show(element, 'ready', 'copy', 'Copy', '', `Copy ${photos(count)} ${from}. Plain text fields paste the links.`)
    }
  }

  function paint(box) {
    const count = Number(box.dataset.count)
    const from = `from @${box.dataset.handle}`
    const state = stateFor(box.dataset.xgrabberPost)
    const [saver, zipper, copier] = box.children
    if (box.dataset.sized !== String(count)) {
      box.dataset.sized = String(count)
      const progress = `${count}/${count}`
      reserve(saver, [`Save ${count}`, `Retry ${count}`, 'Saved', progress], [])
      reserve(zipper, ['ZIP'], ['Zipping', 'Started', 'Failed'])
      reserve(copier, ['Copy'], ['Copying', 'Copied', 'Failed', 'Links', progress])
    }
    paintSave(saver, state.save, count, from)
    paintZip(zipper, state.zip, count, from)
    paintCopy(copier, state.copy, count, from)
  }

  function repaint(postId) {
    for (const box of document.querySelectorAll(`[data-xgrabber-post="${postId}"]`)) paint(box)
  }

  function tint(box, row, article) {
    const actions = [...row.querySelectorAll(ACTIONS)]
    const action = actions.find(element => !element.matches(':hover')) ?? actions[0]
    if (!action) return
    const icon = action.querySelector('svg') ?? action
    const text = action.querySelector('[dir="ltr"]') ?? icon.parentElement
    box.style.setProperty('--xg-grey', getComputedStyle(icon).color)
    box.style.setProperty('--xg-strong', getComputedStyle(article).color)
    box.style.setProperty('--xg-font', getComputedStyle(text).fontFamily)
  }

  function extent(element) {
    let left = Infinity
    let right = -Infinity
    for (const part of element.querySelectorAll('*')) {
      const drawn = part.localName === 'svg' || (!part.closest('svg') && !part.firstElementChild && part.textContent.trim())
      if (!drawn || part.closest('.xg-size')) continue
      const box = part.getBoundingClientRect()
      if (box.width <= 1 || box.height <= 1) continue
      left = Math.min(left, box.left)
      right = Math.max(right, box.right)
    }
    return right > left ? {left, right} : null
  }

  function fits(row, box) {
    const items = [...row.children].map(extent).filter(Boolean)
    const apart = items.every((item, position) => !position || item.left - items[position - 1].right >= GAP - 0.5)
    return apart && box.getBoundingClientRect().right <= row.getBoundingClientRect().right + 0.5
  }

  function place(box, row) {
    const others = [...row.children].filter(child => child !== box).map(child => child.textContent)
    const key = [row.clientWidth, box.dataset.count, ...others].join('|')
    const settled = box.parentElement === row || box.previousElementSibling === row
    if (settled && (measured.get(box) === key || !row.clientWidth)) return
    const focused = box.contains(document.activeElement) ? document.activeElement : null
    delete box.dataset.below
    row.append(box)
    if (row.clientWidth) {
      if (!fits(row, box)) {
        box.dataset.below = ''
        row.after(box)
      }
      measured.set(box, key)
    }
    if (focused instanceof HTMLElement) focused.focus({preventScroll: true})
  }

  const boxOf = article => [...article.querySelectorAll('[data-xgrabber-post]')].find(element => element.closest('article') === article)

  const sizes = new ResizeObserver(entries => {
    for (const {target} of entries) {
      const article = target.closest('article')
      const box = article && boxOf(article)
      if (box && actionRow(article) === target) place(box, target)
    }
  })

  function render(article) {
    const post = readPost(article)
    const row = post?.slots.length ? actionRow(article) : null
    let box = boxOf(article)
    if (box && (!row || box.dataset.xgrabberPost !== post.postId)) {
      box.remove()
      box = null
    }
    if (!row) return
    const {save} = stateFor(post.postId)
    const grown = post.slots.some(slot => !save.list.some(known => known.n === slot.n))
    if (grown && save.state !== 'saving') save.state = 'ready'
    const fresh = !box
    if (fresh) {
      box = document.createElement('div')
      box.dataset.xgrabberPost = post.postId
      box.append(button('save'), button('zip'), button('copy'))
    }
    box.dataset.handle = post.handle
    box.dataset.count = String(post.slots.length)
    paint(box)
    place(box, row)
    sizes.observe(row)
    if (fresh) tint(box, row, article)
  }

  function recolor() {
    for (const box of document.querySelectorAll('[data-xgrabber-post]')) {
      const article = box.closest('article')
      const row = article && actionRow(article)
      if (row) tint(box, row, article)
    }
  }

  function queue(article) {
    dirty.add(article)
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      const batch = [...dirty]
      dirty.clear()
      for (const element of batch) if (element.isConnected) render(element)
    })
  }

  function scrollerOf(link, article) {
    for (let element = link?.parentElement; element && element !== article; element = element.parentElement) {
      if (element.scrollWidth > element.clientWidth && /auto|scroll/.test(getComputedStyle(element).overflowX)) return element
    }
    return null
  }

  async function bringIn(article, postId, wanted) {
    const missing = wanted.filter(slot => !slot.media)
    if (!missing.length) return
    const positions = new Map()
    const deadline = Date.now() + 6000
    for (const slot of missing) {
      if (Date.now() >= deadline) break
      if (slot.media) continue
      const link = linksOf(article).find(element => path(element) === slot.path)
      const scroller = scrollerOf(link, article)
      if (link && scroller) {
        if (!positions.has(scroller)) positions.set(scroller, scroller.scrollLeft)
        const tile = link.getBoundingClientRect()
        const frame = scroller.getBoundingClientRect()
        scroller.scrollTo({left: scroller.scrollLeft + tile.left + tile.width / 2 - frame.left - frame.width / 2, behavior: 'instant'})
      }
      const until = Math.min(deadline, Date.now() + 700)
      while (!slot.media && Date.now() < until) {
        await sleep(40)
        const post = readPost(article)
        if (post?.postId !== postId) break
        for (const seen of post.slots) {
          const waiting = missing.find(item => item.n === seen.n)
          if (waiting && seen.media) waiting.media = seen.media
        }
      }
    }
    for (const [scroller, left] of positions) scroller.scrollTo({left, behavior: 'instant'})
  }

  function send(post, list, total, progress) {
    return new Promise(resolve => {
      try {
        const port = chrome.runtime.connect({name: 'xgrabber-save'})
        port.onMessage.addListener(message => {
          if (message.type === 'saved') {
            progress(message.index)
          } else {
            resolve()
            port.disconnect()
          }
        })
        port.onDisconnect.addListener(() => resolve())
        port.postMessage({handle: post.handle, postId: post.postId, total, photos: list.map(slot => ({index: slot.index, url: slot.media}))})
      } catch {
        resolve()
      }
    })
  }

  async function save(article, post) {
    const state = stateFor(post.postId).save
    if (state.state === 'saving') return
    const known = new Map(state.list.map(slot => [slot.n, slot]))
    for (const slot of post.slots) known.set(slot.n, {...slot, media: slot.media ?? known.get(slot.n)?.media ?? null})
    const retry = state.state === 'partial' && known.size === state.list.length
    const list = [...known.values()].sort((a, b) => a.n - b.n).map((slot, position) => ({...slot, index: position + 1}))
    const wanted = retry ? list.filter(slot => state.failed.has(slot.n)) : list
    Object.assign(state, {state: 'saving', list, done: 0, total: wanted.length})
    repaint(post.postId)
    const saved = new Set()
    const deliver = slots => slots.length ? send(post, slots, list.length, index => {
      saved.add(index)
      state.done = saved.size
      repaint(post.postId)
    }) : null
    try {
      const late = wanted.filter(slot => !slot.media)
      const first = deliver(wanted.filter(slot => slot.media))
      await bringIn(article, post.postId, late)
      await Promise.all([first, deliver(late.filter(slot => slot.media))])
    } finally {
      state.failed = new Set(wanted.filter(slot => !saved.has(slot.index)).map(slot => slot.n))
      state.missing = wanted.filter(slot => !slot.media).length
      state.state = state.failed.size ? 'partial' : 'saved'
      repaint(post.postId)
      queue(article)
    }
  }

  async function fetchPhoto(url) {
    const formats = url.includes('format=webp') ? ['jpg', 'png', 'webp'] : [null]
    for (const format of formats) {
      const address = format ? url.replace('format=webp', `format=${format}`) : url
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const response = await fetch(address, {signal: AbortSignal.timeout(20000)})
          const blob = response.ok ? await response.blob() : null
          if (blob?.size && blob.type.startsWith('image/')) return {url: address, blob}
          if (response.status === 404 && format && format !== 'webp') break
        } catch {}
      }
    }
    return {url, blob: null}
  }

  async function fetchPost(article, post) {
    const wanted = post.slots.map((slot, position) => ({...slot, index: position + 1}))
    await bringIn(article, post.postId, wanted)
    const found = wanted.filter(slot => slot.media)
    return {count: wanted.length, list: await Promise.all(found.map(async slot => ({index: slot.index, ...await fetchPhoto(slot.media)})))}
  }

  function dataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  }

  async function clipboardParts(list) {
    const sources = await Promise.all(list.map(photo => photo.blob ? dataUrl(photo.blob).catch(() => null) : null))
    return {
      html: list.map((photo, position) => `<img src="${(sources[position] ?? photo.url).replaceAll('&', '&amp;')}">`).join(''),
      text: list.map(photo => photo.url).join('\n'),
      linked: sources.filter(source => !source).length
    }
  }

  async function storedZip(files) {
    const table = Uint32Array.from({length: 256}, (_, byte) => {
      let value = byte
      for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
      return value
    })
    const record = fields => {
      const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)))
      let at = 0
      for (const [size, value] of fields) {
        if (size === 2) view.setUint16(at, value, true)
        else view.setUint32(at, value, true)
        at += size
      }
      return view.buffer
    }
    const now = new Date()
    const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1
    const date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate()
    const body = []
    const directory = []
    let offset = 0
    let listed = 0
    for (const {name, blob} of files) {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let crc = 0xffffffff
      for (const byte of bytes) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8)
      crc = (crc ^ 0xffffffff) >>> 0
      const label = new TextEncoder().encode(name)
      const shared = [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, date], [4, crc], [4, bytes.length], [4, bytes.length], [2, label.length], [2, 0]]
      const local = record([[4, 0x04034b50], ...shared])
      const central = record([[4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]])
      body.push(local, label, bytes)
      directory.push(central, label)
      offset += local.byteLength + label.length + bytes.length
      listed += central.byteLength + label.length
    }
    const end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, listed], [4, offset], [2, 0]])
    return new Blob([...body, ...directory, end], {type: 'application/zip'})
  }

  function download(blob, name) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  }

  function settle(postId, state, after) {
    repaint(postId)
    clearTimeout(state.timer)
    if (!after) return
    state.timer = setTimeout(() => {
      state.state = 'ready'
      repaint(postId)
    }, after)
  }

  async function zip(article, post) {
    const state = stateFor(post.postId).zip
    if (state.state === 'zipping') return
    state.state = 'zipping'
    settle(post.postId, state)
    let count = post.slots.length
    let failed = count
    try {
      const fetched = await fetchPost(article, post)
      count = fetched.count
      const ready = fetched.list.filter(photo => photo.blob)
      failed = count - ready.length
      if (failed) throw new Error('Incomplete')
      const width = Math.max(2, String(count).length)
      const files = ready.map(photo => ({
        name: `${String(photo.index).padStart(width, '0')}.${new URL(photo.url).searchParams.get('format')}`,
        blob: photo.blob
      }))
      download(await storedZip(files), `${post.handle} ${post.postId}.zip`)
      Object.assign(state, {state: 'started', count})
      settle(post.postId, state, 4000)
    } catch {
      Object.assign(state, {state: 'failed', count, failed: failed || count})
      settle(post.postId, state)
    }
  }

  async function copy(article, post) {
    const state = stateFor(post.postId).copy
    if (state.state === 'copying') return
    state.state = 'copying'
    settle(post.postId, state)
    try {
      const work = fetchPost(article, post).then(async ({count, list}) => {
        if (!list.length) throw new Error('No photos to copy')
        return {...await clipboardParts(list), found: list.length, count}
      })
      const part = (type, key) => work.then(result => new Blob([result[key]], {type}))
      await navigator.clipboard.write([new ClipboardItem({'text/html': part('text/html', 'html'), 'text/plain': part('text/plain', 'text')})])
      const {found, linked, count} = await work
      Object.assign(state, {state: 'copied', found, linked, count})
      settle(post.postId, state, 4000)
    } catch {
      state.state = 'failed'
      settle(post.postId, state)
    }
  }

  function guard(event) {
    const box = event.target instanceof Element ? event.target.closest('[data-xgrabber-post]') : null
    if (!box) return
    event.stopImmediatePropagation()
    if (event.type !== 'click' && event.type !== 'auxclick') return
    event.preventDefault()
    const pressed = event.target.closest('[data-xgrabber]')
    const article = box.closest('article')
    if (event.type !== 'click' || !event.isTrusted || event.detail > 1 || !pressed || !article) return
    const post = readPost(article)
    if (post?.postId !== box.dataset.xgrabberPost) return queue(article)
    const actions = {save, zip, copy}
    actions[pressed.dataset.xgrabber](article, post)
  }

  for (const type of EVENTS) window.addEventListener(type, guard, true)

  new MutationObserver(records => {
    for (const {target, addedNodes} of records) {
      const host = (target instanceof Element ? target : target.parentElement)?.closest('article')
      if (host) queue(host)
      for (const node of addedNodes) {
        if (!(node instanceof Element)) continue
        if (node.localName === 'article') queue(node)
        for (const article of node.getElementsByTagName('article')) queue(article)
      }
    }
  }).observe(document, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'src']})

  for (const article of document.getElementsByTagName('article')) queue(article)

  const themed = new MutationObserver(() => {
    requestAnimationFrame(recolor)
    setTimeout(recolor, 400)
  })
  const watchTheme = () => {
    for (const element of [document.documentElement, document.body]) {
      themed.observe(element, {attributes: true, attributeFilter: ['class', 'style', 'data-theme']})
    }
    recolor()
  }
  if (document.body) watchTheme()
  else document.addEventListener('DOMContentLoaded', watchTheme, {once: true})
  document.fonts.addEventListener('loadingdone', () => {
    for (const article of document.getElementsByTagName('article')) {
      const box = boxOf(article)
      if (!box) continue
      measured.delete(box)
      queue(article)
    }
  })
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTimeout(recolor, 400))
})()
