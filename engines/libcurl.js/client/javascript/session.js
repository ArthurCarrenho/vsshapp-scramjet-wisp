//vssh fork: o curl roda quando chega alguma coisa da rede, e não a cada volta de um setInterval. O
//setInterval roda a cada 4 ms: uma resposta esperava até a volta seguinte, e um pedido que só espera
//(um SSE, um long poll, um WebSocket parado) acordava a thread 250 vezes por segundo.
const rodadas_do_curl = new Set();
let aviso_do_curl = null;
let aviso_pendente = false;

//Os pacotes que chegam juntos viram uma rodada só.
function acordar_o_curl() {
  if (aviso_pendente || !rodadas_do_curl.size) return;
  if (!aviso_do_curl) {
    aviso_do_curl = new MessageChannel();
    aviso_do_curl.port1.onmessage = () => {
      aviso_pendente = false;
      for (let rodada of [...rodadas_do_curl]) rodada();
    };
  }
  aviso_pendente = true;
  aviso_do_curl.port2.postMessage(null);
}

//O teto entre duas rodadas sem nada da rede. Um transporte que não é o wisp não avisa ninguém, e fica
//com o passo curto.
function teto_da_rodada() {
  return api.transport === "wisp" ? 100 : 0;
}

class CurlSession {
  constructor(options={}) {
    check_loaded(true);

    this.options = options;
    this.session_ptr = _session_create();
    this.active_requests = 0;
    this.event_loop = null;
    this.requests_list = [];
    this.to_remove = [];
  
    this.end_callback_ptr = Module.addFunction((request_id, error) => {
      this.end_callback(request_id, error);
    }, "vii");
    this.headers_callback_ptr = Module.addFunction((request_id, chunk_ptr, chunk_size) => {
      this.headers_callback(request_id, chunk_ptr, chunk_size)
    }, "viii");
    this.data_callback_ptr = Module.addFunction((request_id, chunk_ptr, chunk_size) => {
      this.data_callback(request_id, chunk_ptr, chunk_size)
    }, "viii");
    this.request_callbacks = {};
    this.last_request_id = 0;
  }

  assert_ready() {
    if (!this.session_ptr) {
      throw new Error("session has been removed");
    }
  }

  set_connections(connections_limit, cache_limit, host_conn_limit=0) {
    this.assert_ready();
    _session_set_options(this.session_ptr, connections_limit, cache_limit, host_conn_limit);
  }

  end_callback(request_id, error) {
    this.active_requests--;
    this.request_callbacks[request_id].end(error);
    delete this.request_callbacks[request_id];
  }

  data_callback(request_id, chunk_ptr, chunk_size) {
    let data = Module.HEAPU8.subarray(chunk_ptr, chunk_ptr + chunk_size);
    let chunk = new Uint8Array(data);
    this.request_callbacks[request_id].data(chunk);
  }

  headers_callback(request_id, chunk_ptr, chunk_size) {
    let data = Module.HEAPU8.subarray(chunk_ptr, chunk_ptr + chunk_size);
    let chunk = new Uint8Array(data);
    this.request_callbacks[request_id].headers(chunk);
  }

  create_request(url, js_data_callback, js_end_callback, js_headers_callback) {
    this.assert_ready();
    let request_id = this.last_request_id++;
    this.request_callbacks[request_id] = {
      end: js_end_callback,
      data: js_data_callback,
      headers: js_headers_callback
    }
  
    let request_ptr = c_func(_create_request, [
      url, request_id, this.data_callback_ptr, this.end_callback_ptr, this.headers_callback_ptr
    ]);
    return request_ptr;
  }

  remove_request_now(request_ptr) {
    // vssh fork: o close_now já limpou cada pedido que a sessão tinha. Uma remoção agendada antes do
    // fechamento e disparada depois dele limparia o mesmo pedido outra vez, na memória do wasm.
    if (!this.session_ptr && this.requests_closed && this.requests_closed.has(request_ptr)) {
      return;
    }
    if (this.session_ptr) {
      _session_remove_request(this.session_ptr, request_ptr);
    }
    _request_cleanup(request_ptr);
    
    let request_index = this.requests_list.indexOf(request_ptr);
    if (request_index !== -1) {
      this.requests_list.splice(request_index, 1);
    }
  }

  //remove the request on the next iteration of the loop
  remove_request(request_ptr) {
    // vssh fork: o fim de um pedido pode chegar depois do fechamento da sessão (o abort de um pedido
    // em voo quando o transporte é recriado). O close_now já o limpou, e o assert_ready lançaria
    // "session has been removed" de dentro do listener do AbortSignal, sem ninguém para pegar.
    if (!this.session_ptr) {
      return;
    }
    setTimeout(() => {
      this.remove_request_now(request_ptr);
    }, 1)
  }

  start_request(request_ptr) {
    this.assert_ready();
    _session_add_request(this.session_ptr, request_ptr);
    _session_perform(this.session_ptr);

    this.active_requests++;
    this.requests_list.push(request_ptr);
  
    if (this.event_loop) {
      return;
    }
    
    this.rodada ??= () => this.event_loop_func();
    rodadas_do_curl.add(this.rodada);
    this.agendar_rodada();
  }

  agendar_rodada() {
    let espera = _session_get_timeout(this.session_ptr);
    let teto = teto_da_rodada();
    this.event_loop = setTimeout(this.rodada, espera < 0 ? teto : Math.min(espera, teto));
  }

  event_loop_func() {
    clearTimeout(this.event_loop);
    if (!this.session_ptr) return this.parar_rodadas();

    let libcurl_active = _session_get_active(this.session_ptr);
    if (libcurl_active || this.active_requests) {
      _session_perform(this.session_ptr);
      //o fim de um pedido pode ter fechado a sessão
      if (this.session_ptr) this.agendar_rodada();
      else this.parar_rodadas();
    }
    else {
      this.parar_rodadas();
    }
  }

  parar_rodadas() {
    clearTimeout(this.event_loop);
    this.event_loop = null;
    rodadas_do_curl.delete(this.rodada);
  }

  close_now() {
    // vssh fork: a cópia da lista, porque remove_request_now tira o pedido dela, e percorrer a lista
    // enquanto ela encolhe pulava um pedido a cada dois. O conjunto guarda quem foi limpo aqui.
    this.requests_closed = new Set(this.requests_list);
    for (let request_ptr of [...this.requests_list]) {
      this.remove_request_now(request_ptr);
    }
    this.parar_rodadas();
    _session_cleanup(this.session_ptr);
    this.session_ptr = null;
    Module.removeFunction(this.end_callback_ptr);
    Module.removeFunction(this.headers_callback_ptr);
    Module.removeFunction(this.data_callback_ptr);
  }

  close() {
    this.assert_ready();
    setTimeout(() => {
      this.close_now();
    }, 1);
  }

  //wrap request callbacks using a readable stream and return the new callbacks
  stream_response(url, headers_callback, end_callback, abort_signal) {
    let stream_controller;
    let aborted = false;
    let headers_received = false;

    let stream = new ReadableStream({
      start(controller) {
        stream_controller = controller;
      }
    });

    if (abort_signal instanceof AbortSignal) {
      abort_signal.addEventListener("abort", () => {
        if (aborted) return;
        aborted = true;
        if (headers_received) {
          stream_controller.error("The operation was aborted.");
        }
        real_end_callback(-1);
      });
    }

    let real_data_callback = (new_data) => {
      if (!headers_received) {
        headers_received = true;
        headers_callback(stream);
      }

      try {
        stream_controller.enqueue(new_data);
      }
      catch (e) {
        //the readable stream has been closed elsewhere, so cancel the request
        if (aborted) return;
        aborted = true;
        if (e instanceof TypeError) {
          end_callback(-1);
        }
        else {
          throw e;
        }
      }
    }

    let real_end_callback = (error) => {
      if (!headers_received && error === 0) {
        headers_received = true;
        headers_callback(stream);
      }

      // vssh fork: um pedido que falha depois dos cabeçalhos (a conexão que cai no meio do corpo,
      // o prazo que estoura) erra o corpo, como o fetch de um navegador. Fechá-lo normalmente
      // entregava à página um corpo cortado como se estivesse inteiro: um script truncado que
      // quebra em silêncio, uma imagem pela metade, um download menor que o arquivo, e o cache de
      // páginas guardando a metade como a resposta.
      try {
        if (error > 0 && headers_received) {
          stream_controller.error(new TypeError(`Request failed with error code ${error}: ${get_error_str(error)}`));
        }
        else {
          stream_controller.close();
        }
      }
      catch {}
      end_callback(error);
    }

    return this.create_request(url, real_data_callback, real_end_callback, () => {});
  }
}