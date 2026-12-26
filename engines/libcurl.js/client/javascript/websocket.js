//as flags de um quadro, de curl/websockets.h
const ws_flags = { TEXT: 1, BINARY: 2, CONT: 4, CLOSE: 8, PING: 16, PONG: 64 };

//quanto o servidor tem para responder ao nosso quadro de fechamento
const PRAZO_DO_FECHAMENTO = 3000;

class CurlWebSocket extends CurlSession {
  constructor(url, protocols=[], options={}) {    
    if (!url.startsWith("wss://") && !url.startsWith("ws://")) {
      throw new SyntaxError("invalid url");
    }
    super();
    
    this.url = url;
    this.protocols = protocols;
    this.options = options;

    this.onopen = () => {};
    this.onerror = () => {};
    this.onmessage = () => {};
    this.onclose = () => {};

    this.connected = false;
    this.ended = false;
    this.closing = null;
    this.recv_timer = null;
    this.recv_round = null;
    this.http_handle = null;
    this.recv_buffer = [];
    this.close_payload = [];
    this.send_queue = [];
    this.protocol = "";

    try {
      check_proxy(this.options.proxy);
      this.set_connections(1, 0);
      this.connect();
    }
    catch (e) {
      this.end(1006, "", true);
      throw e;
    }
  }

  connect() {
    let data_callback = () => {};
    let headers_callback = () => {};
    let finish_callback = (error) => {
      if (this.ended) return;
      if (error === 0) {
        this.connected = true;
        let protocol_ptr = _get_websocket_protocol(this.http_handle);
        this.protocol = protocol_ptr ? UTF8ToString(protocol_ptr) : "";
        //vssh fork: a rede acorda a leitura, como acorda um pedido (ver session.js)
        this.recv_round = () => this.drain();
        rodadas_do_curl.add(this.recv_round);
        this.onopen();
        //o servidor pode ter falado junto com a resposta 101
        acordar_o_curl();
      }
      else {
        error_msg(`Websocket "${this.url}" encountered error code ${error}: ${get_error_str(error)}`);
        this.end(1006, "", true);
      }
    };
    let request_options = {
      headers: this.options.headers || {}
    };
    if (typeof this.protocols === "string")
      this.protocols = [this.protocols];
    if (this.protocols && this.protocols.length) {
      request_options.headers["Sec-Websocket-Protocol"] = this.protocols.join(", ");
    }
    if (this.options.verbose) {
      request_options._libcurl_verbose = 1;
    }
    //vssh fork: the same "insecure" key that http_set_options reads for HTTP requests, so a
    //wss:// connection to a host whose certificate the person accepted opens too.
    if (this.options.insecure) {
      request_options.insecure = true;
    }
    //vssh fork: the curl-impersonate profile, the same key http_set_options reads for HTTP.
    if (this.options.impersonate) {
      request_options._vssh_impersonate = this.options.impersonate;
    }

    this.http_handle = this.create_request(this.url, data_callback, finish_callback, headers_callback);
    c_func(_http_set_options, [this.http_handle, JSON.stringify(request_options), null, 0]);
    _websocket_set_options(this.http_handle);
    if (this.options.proxy) {
      c_func_str(_request_set_proxy, [this.http_handle, this.options.proxy]);
    }
    this.start_request(this.http_handle);
  }

  //vssh fork: lê tudo o que já chegou. Um quadro por volta deixaria uma rajada de mensagens na fila,
  //e a leitura só volta quando a rede avisa.
  drain() {
    clearTimeout(this.recv_timer);
    while (!this.ended && this.recv()) {}
    if (this.ended) return;
    this.flush();
    this.recv_timer = setTimeout(this.recv_round, teto_da_rodada());
  }

  //lê um pedaço de quadro, e diz se vale ler outro
  recv() {
    let buffer_size = 64*1024;
    let result_ptr = _recv_from_websocket(this.http_handle, buffer_size);
    let data_ptr = _get_result_buffer(result_ptr);
    let result_code = _get_result_code(result_ptr);
    let flags = _get_result_flags(result_ptr);
    let bytes_left = _get_result_bytes_left(result_ptr);
    let data = null;
    if (result_code === 0) {
      data = Module.HEAPU8.slice(data_ptr, data_ptr + _get_result_size(result_ptr));
    }
    _free(data_ptr);
    _free(result_ptr);

    //CURLE_AGAIN - nothing to read now
    if (result_code === 81) return false;

    if (result_code !== 0) {
      //o servidor que derruba a conexão depois do nosso quadro de fechamento terminou o que pedimos
      if (this.closing) this.end(this.closing.code, this.closing.reason);
      else {
        error_msg(`Websocket "${this.url}" encountered error code ${result_code}: ${get_error_str(result_code)}`);
        this.end(1006, "", true);
      }
      return false;
    }

    if (flags & ws_flags.CLOSE) {
      this.close_payload.push(data);
      if (!bytes_left) this.closed_by_server(merge_arrays(this.close_payload));
      return true;
    }
    if (flags & (ws_flags.PING | ws_flags.PONG)) return true;

    this.recv_buffer.push(data);
    //vssh fork: a mensagem termina no último pedaço do último quadro. O tamanho do pedaço não diz
    //isso: uma mensagem de 64 KB exatos enche o buffer, e uma mensagem fragmentada vem em vários
    //quadros, cada um marcado com CONT menos o último.
    if (!bytes_left && !(flags & ws_flags.CONT)) {
      let full_data = this.recv_buffer.length === 1 ? data : merge_arrays(this.recv_buffer);
      this.recv_buffer = [];
      //depois do close() do site ele não ouve mais mensagem nenhuma
      if (!this.closing)
        this.onmessage(flags & ws_flags.TEXT ? new TextDecoder().decode(full_data) : full_data);
    }
    return true;
  }

  //o quadro de fechamento do servidor: o código em dois bytes e a frase
  closed_by_server(payload) {
    let code = payload.length >= 2 ? payload[0] << 8 | payload[1] : 1005;
    let reason = payload.length > 2 ? new TextDecoder().decode(payload.subarray(2)) : "";
    //a resposta leva o mesmo código
    if (!this.closing) this.queue(payload.slice(0, 2), ws_flags.CLOSE);
    this.end(code, reason);
  }

  //the connection is over; `failed` means that it never opened, or that it broke
  end(code, reason, failed=false) {
    if (this.ended) return;
    this.ended = true;
    this.connected = false;
    clearTimeout(this.recv_timer);
    clearTimeout(this.close_timer);
    rodadas_do_curl.delete(this.recv_round);
    this.send_queue = [];
    if (this.session_ptr) super.close();

    if (failed) this.onerror();
    this.onclose(code, reason, !failed);
  }

  send(data) {
    if (!this.connected || this.closing) return;
    let is_text = typeof data === "string";
    this.queue(is_text ? new TextEncoder().encode(data) : data, is_text ? ws_flags.TEXT : ws_flags.BINARY);
  }

  queue(data, flags) {
    this.send_queue.push({ data, flags, offset: 0 });
    this.flush();
  }

  //vssh fork: manda a fila na ordem. O que a conexão não aceita agora fica para a próxima rodada, e
  //ignorar a recusa cortaria um quadro no meio.
  flush() {
    while (this.send_queue.length) {
      let next = this.send_queue[0];
      let rest = next.offset ? next.data.subarray(next.offset) : next.data;
      let data_ptr = allocate_array(rest);
      let result_code = _send_to_websocket(this.http_handle, data_ptr, rest.length, next.flags);
      _free(data_ptr);
      next.offset += _get_websocket_sent();
      if (result_code === 81) return;
      this.send_queue.shift();
    }
  }

  get bufferedAmount() {
    let total = 0;
    for (let { data, offset } of this.send_queue) total += data.length - offset;
    return total;
  }

  close(code=1000, reason="") {
    if (this.ended || this.closing) return;
    if (!this.connected) {
      this.end(1006, "", true);
      return;
    }
    this.closing = { code, reason };
    this.queue(merge_arrays([
      new Uint8Array([code >> 8, code & 255]), new TextEncoder().encode(reason)
    ]), ws_flags.CLOSE);
    this.close_timer = setTimeout(() => this.end(code, reason), PRAZO_DO_FECHAMENTO);
  }
}
