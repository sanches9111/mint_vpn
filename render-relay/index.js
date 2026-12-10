// Посредник для Telegram-прокси на Render (бесплатный тариф).
//
// Зачем: на мобильных операторах закрыт адрес Cloudflare, который выдаёт DNS,
// и порт 80. Здесь обычный HTTPS на 443 со своим именем (*.onrender.com),
// которое никому не интересно.
//
// Протокол тот же, что у Cloudflare-воркера: WebSocket /apiws?dst=<IP>&dc=<N>,
// внутри — поток байтов до Telegram DC на порт 443.
const http = require('http');
const net = require('net');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 10000;
const TARGET_PORT = 443;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('mint relay ok\n');
});

const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });

server.on('upgrade', (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws, req) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    ws.close();
    return;
  }

  const dst = url.searchParams.get('dst');
  if (!dst || !/^[0-9a-fA-F.:]+$/.test(dst)) {
    ws.close();
    return;
  }

  const tcp = net.connect({ host: dst, port: TARGET_PORT });
  let opened = false;

  tcp.setNoDelay(true);
  tcp.setTimeout(120000);
  tcp.on('timeout', () => tcp.destroy());

  tcp.on('connect', () => {
    opened = true;
    ws.on('message', (data) => {
      if (tcp.writable) tcp.write(data);
    });
  });

  tcp.on('data', (chunk) => {
    if (ws.readyState === ws.OPEN) ws.send(chunk);
  });

  tcp.on('error', () => {
    try {
      ws.close();
    } catch {}
  });

  tcp.on('close', () => {
    try {
      ws.close();
    } catch {}
  });

  ws.on('close', () => tcp.destroy());
  ws.on('error', () => tcp.destroy());

  // Render режет «молчащие» соединения — держим их пингом.
  const ping = setInterval(() => {
    if (ws.readyState === ws.OPEN) {
      try {
        ws.ping();
      } catch {}
    } else {
      clearInterval(ping);
    }
  }, 25000);

  ws.on('close', () => clearInterval(ping));

  if (!opened) {
    tcp.setTimeout(10000, () => tcp.destroy());
  }
});

server.listen(PORT, () => {
  console.log(`mint relay слушает ${PORT}`);
});
