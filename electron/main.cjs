const { app, BrowserWindow } = require('electron')
const { ipcMain } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

let server
let mainWindow
const staticPort = 43127

const root = path.resolve(__dirname, '..')
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
}

function startServer() {
  server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    const requestedPath = pathname === '/' ? '/index.html' : pathname
    const filePath = path.resolve(root, '.' + requestedPath)
    if (!filePath.startsWith(root + path.sep)) {
      response.writeHead(403).end()
      return
    }
    fs.readFile(filePath, (error, data) => {
      if (error) {
        response.writeHead(404).end()
        return
      }
      response.writeHead(200, {
        'Content-Type': mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      })
      response.end(data)
    })
  })
  server.listen(staticPort, '127.0.0.1')
}

async function createWindow() {
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve))
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 850,
    minHeight: 600,
    backgroundColor: '#fff8f8',
    icon: path.join(root, 'build', 'icon.png'),
    frame: false,
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })
  mainWindow.loadURL(`http://127.0.0.1:${staticPort}/`)
  const sendMaximized = () =>
    mainWindow?.webContents.send('window:maximized', mainWindow.isMaximized())
  mainWindow.on('maximize', sendMaximized)
  mainWindow.on('unmaximize', sendMaximized)
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  require('electron').Menu.setApplicationMenu(null)
  startServer()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  if (server) server.close()
})

ipcMain.handle('window:minimize', () => mainWindow?.minimize())
ipcMain.handle('window:maximize', () => {
  if (!mainWindow) return
  if (mainWindow.isMaximized()) mainWindow.unmaximize()
  else mainWindow.maximize()
})
ipcMain.handle('window:close', () => mainWindow?.close())
ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() || false)
