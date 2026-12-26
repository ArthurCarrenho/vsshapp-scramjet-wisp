// O pedido síncrono de uma página (`XMLHttpRequest` com `async = false`).
//
// Um pedido síncrono feito por um documento não passa pelo service worker do motor: o Chrome o manda
// direto à rede, e o endereço reescrito cairia no portal. O transporte da página também não serve,
// porque ele mora na thread que o próprio pedido parou. O cliente do motor (`sincrono.ts`, em
// `engines/scramjet/packages/core`) manda então o pedido inteiro para cá, por um `XMLHttpRequest`
// síncrono de verdade, e este processo o faz a partir do servidor.
//
// Cada chamada é um salto só: o redirecionamento volta ao cliente, que tem o jar de cookies e monta
// o pedido seguinte. O destino passa pela mesma régua de uma stream wisp (`decidirDestino`), sobre o
// endereço resolvido, e o socket conecta nesse endereço.
//
// O corpo da resposta desta rota é um envelope: quatro bytes com o tamanho do JSON, o JSON (`status`,
// `texto`, `cabecalhos`, ou `erro`) e os bytes do corpo do site, já descomprimidos.

import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { decidirDestino, LITERAL_IPV6 } from './rede.js';

const TETO_DO_PEDIDO = 32 * 1024 * 1024;
const TETO_DA_RESPOSTA = 64 * 1024 * 1024;
const PRAZO_MS = 30_000;

// Cabeçalhos que valem para uma conexão, e não para o pedido.
const DE_CONEXAO = new Set(['connection', 'keep-alive', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'host', 'content-length', 'expect']);

async function lerTudo(fluxo, teto) {
  const pedacos = [];
  let total = 0;
  for await (const pedaco of fluxo) {
    total += pedaco.length;
    if (total > teto) throw Object.assign(new Error('grande demais'), { code: 'GRANDE_DEMAIS' });
    pedacos.push(pedaco);
  }
  return Buffer.concat(pedacos);
}

function descomprimir(resposta) {
  let fluxo = resposta;
  const codigos = String(resposta.headers['content-encoding'] || '').toLowerCase().split(',').map((c) => c.trim()).filter(Boolean);
  for (const codigo of codigos.reverse()) {
    let passo;
    if (codigo === 'gzip' || codigo === 'x-gzip' || codigo === 'deflate') passo = zlib.createUnzip({ finishFlush: zlib.constants.Z_SYNC_FLUSH });
    else if (codigo === 'br') passo = zlib.createBrotliDecompress({ finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH });
    else continue;
    fluxo.on('error', (erro) => passo.destroy(erro));
    fluxo = fluxo.pipe(passo);
  }
  return fluxo;
}

/**
 * Faz um salto do pedido e devolve `{ status, texto, cabecalhos, corpo }`.
 *
 * @param {{ url: string, metodo: string, cabecalhos: [string, string][], corpo?: Buffer }} pedido
 * @param {{ nivel: number, resolver: (h: string) => Promise<string>, decidir?: Function, prazoMs?: number }} opcoes
 */
export async function fazerPedido(pedido, { nivel, resolver, decidir = decidirDestino, prazoMs = PRAZO_MS }) {
  const url = new URL(pedido.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw Object.assign(new Error('esquema recusado'), { code: 'ESQUEMA' });
  const host = url.hostname;
  if (LITERAL_IPV6.test(host)) throw Object.assign(new Error('literal IPv6'), { code: 'RECUSADO' });
  const porta = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
  const ip = net.isIP(host) ? host : await resolver(host);
  const decisao = decidir({ ip, porta, nivel });
  if (!decisao.permitido) throw Object.assign(new Error(`destino recusado: ${decisao.motivo}`), { code: 'RECUSADO' });

  const cabecalhos = {};
  for (const [nome, valor] of pedido.cabecalhos || []) {
    if (!DE_CONEXAO.has(String(nome).toLowerCase())) cabecalhos[nome] = valor;
  }
  cabecalhos['Accept-Encoding'] = 'gzip, deflate, br';
  if (pedido.corpo) cabecalhos['Content-Length'] = pedido.corpo.length;

  const sinal = AbortSignal.timeout(prazoMs);
  const resposta = await new Promise((ok, falha) => {
    const cliente = url.protocol === 'https:' ? https : http;
    const saida = cliente.request(url, {
      method: pedido.metodo,
      headers: cabecalhos,
      // O endereço conferido acima é o que o socket usa: o nome não se resolve de novo.
      lookup: (_nome, opcoes, pronto) => opcoes?.all ? pronto(null, [{ address: ip, family: 4 }]) : pronto(null, ip, 4),
      agent: false,
      signal: sinal,
    }, ok);
    saida.on('error', falha);
    saida.end(pedido.corpo);
  });

  const lista = [];
  for (let i = 0; i < resposta.rawHeaders.length; i += 2) {
    const nome = resposta.rawHeaders[i];
    if (/^(transfer-encoding|connection|keep-alive)$/i.test(nome)) continue;
    lista.push([nome, resposta.rawHeaders[i + 1]]);
  }
  const semCorpo = pedido.metodo === 'HEAD' || resposta.statusCode === 204 || resposta.statusCode === 304;
  if (semCorpo) resposta.resume();

  return {
    status: resposta.statusCode,
    texto: resposta.statusMessage || '',
    cabecalhos: lista,
    corpo: semCorpo ? Buffer.alloc(0) : await lerTudo(descomprimir(resposta), TETO_DA_RESPOSTA),
  };
}

function envelope(dados, corpo = Buffer.alloc(0)) {
  const json = Buffer.from(JSON.stringify(dados));
  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(json.length);
  return Buffer.concat([tamanho, json, corpo]);
}

/** Atende `POST /sincrono`. */
export async function atenderSincrono(req, res, opcoes) {
  // O cabeçalho próprio obriga o navegador a pedir licença (o preflight do CORS) quando quem chama
  // é de outra origem, e esta rota não a dá.
  if (req.method !== 'POST' || req.headers['x-vssh-sincrono'] !== '1') {
    res.writeHead(400, { 'Cache-Control': 'no-store' }).end();
    return;
  }
  let saida;
  try {
    const pedido = JSON.parse((await lerTudo(req, TETO_DO_PEDIDO)).toString('utf8'));
    const metodo = String(pedido.metodo || 'GET');
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(metodo) || /^(connect|trace|track)$/i.test(metodo)) throw Object.assign(new Error('método recusado'), { code: 'METODO' });
    const r = await fazerPedido({
      url: String(pedido.url),
      metodo,
      cabecalhos: Array.isArray(pedido.cabecalhos) ? pedido.cabecalhos : [],
      corpo: typeof pedido.corpo === 'string' ? Buffer.from(pedido.corpo, 'base64') : undefined,
    }, opcoes);
    saida = envelope({ status: r.status, texto: r.texto, cabecalhos: r.cabecalhos }, r.corpo);
  } catch (erro) {
    const codigo = erro?.name === 'TimeoutError' || erro?.name === 'AbortError' ? 'PRAZO' : erro?.code || erro?.name || 'ERRO';
    opcoes.aoFalhar?.(codigo);
    saida = envelope({ erro: codigo });
  }
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Length': saida.length });
  res.end(saida);
}
