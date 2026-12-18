const root = import.meta.dir

Bun.serve({
  port: 3000,
  async fetch(request) {
    const url = new URL(request.url)
    let pathname = decodeURIComponent(url.pathname)
    if (pathname === '/') pathname = '/index.html'
    const file = Bun.file(`${root}${pathname}`)
    if (await file.exists()) return new Response(file)
    return new Response('Not found', { status: 404 })
  },
})

console.log('Taipingu: http://localhost:3000')
