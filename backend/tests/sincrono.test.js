// O XHR síncrono de uma página, com o processo do motor de pé e um site HTTP de verdade no loopback
// desta conta, que a régua de rede deixa abrir.

import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { createServer } from 'node:http';
import zlib from 'node:zlib';
import { subirServidor, runtimeAusente } from './subir-servidor.js';

const pulo = runtimeAusente() || false;
let srv;
let site;
let base;
const vistos = [];

before(async () => {
  if (pulo) return;
  srv = await subirServidor({ env: { VSSH_APP_TOKEN: 'segredo' } });
  site = createServer((req, res) => {
    let corpo = '';
    req.on('data', (b) => { corpo += b; });
    req.on('end', () => {
      vistos.push({ metodo: req.method, url: req.url, headers: req.headers, corpo });
      if (req.url === '/gzip') return res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Type': 'text/plain' }).end(zlib.gzipSync('olá'));
      if (req.url === '/vai') return res.writeHead(302, { Location: '/chega', 'Set-Cookie': ['a=1', 'b=2'] }).end();
      return res.writeHead(201, 'Feito', { 'Content-Type': 'text/plain' }).end('eco');
    });
  });
  await new Promise((ok) => site.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${site.address().port}`;
});
after(async () => { site?.close(); await srv?.encerrar(); });

async function pedir(pedido, headers = {}) {
  const r = await fetch(`${srv.url}/sincrono`, {
    method: 'POST',
    headers: { 'X-Vssh-Sincrono': '1', 'X-Vssh-App-Token': 'segredo', ...headers },
    body: JSON.stringify(pedido),
  });
  if (r.status !== 200) return { http: r.status };
  const bruto = Buffer.from(await r.arrayBuffer());
  const n = bruto.readUInt32BE(0);
  return { ...JSON.parse(bruto.subarray(4, 4 + n)), corpo: bruto.subarray(4 + n).toString() };
}

test('o pedido chega ao site com método, cabeçalhos e corpo, e a resposta volta inteira', { skip: pulo }, async () => {
  const r = await pedir({ url: `${base}/x?q=1`, metodo: 'PUT', cabecalhos: [['Cookie', 'u=9'], ['X-A', 'b'], ['Host', 'outro']], corpo: Buffer.from('corpo é').toString('base64') });
  assert.deepEqual([r.status, r.texto, r.corpo], [201, 'Feito', 'eco']);
  const v = vistos.at(-1);
  assert.deepEqual([v.metodo, v.url, v.corpo, v.headers.cookie, v.headers['x-a']], ['PUT', '/x?q=1', 'corpo é', 'u=9', 'b']);
  assert.equal(v.headers.host, new URL(base).host);
});

test('o redirecionamento volta ao cliente com cada Set-Cookie, e o corpo comprimido volta aberto', { skip: pulo }, async () => {
  const vai = await pedir({ url: `${base}/vai`, metodo: 'GET' });
  assert.equal(vai.status, 302);
  assert.deepEqual(vai.cabecalhos.filter(([n]) => n === 'Set-Cookie').map(([, v]) => v), ['a=1', 'b=2']);
  assert.equal((await pedir({ url: `${base}/gzip`, metodo: 'GET' })).corpo, 'olá');
});

test('a régua de rede vale aqui: metadata nunca, rede privada só com o nível, loopback sem escuta não', { skip: pulo }, async () => {
  assert.equal((await pedir({ url: 'http://169.254.169.254/', metodo: 'GET' }, { 'X-Vssh-Rede-Nivel': '3' })).erro, 'RECUSADO');
  assert.equal((await pedir({ url: 'http://10.0.0.1/', metodo: 'GET' })).erro, 'RECUSADO');
  assert.equal((await pedir({ url: 'http://127.0.0.1:9/', metodo: 'GET' })).erro, 'RECUSADO');
  assert.equal((await pedir({ url: 'file:///etc/passwd', metodo: 'GET' })).erro, 'ESQUEMA');
});

test('sem o token do portal ou sem o cabeçalho próprio, o pedido não sai', { skip: pulo }, async () => {
  const antes = vistos.length;
  assert.equal((await pedir({ url: base, metodo: 'GET' }, { 'X-Vssh-App-Token': 'outro' })).http, 403);
  assert.equal((await pedir({ url: base, metodo: 'GET' }, { 'X-Vssh-Sincrono': '0' })).http, 400);
  assert.equal(vistos.length, antes);
  assert.ok(srv.vivo(), srv.saida());
});
