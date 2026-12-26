#include <stdlib.h>

#include "curl/curl.h"
#include "curl/websockets.h"

#include "types.h"
#include "util.h"

extern CURLM* multi_handle;

struct WSResult* recv_from_websocket(CURL* http_handle, int buffer_size) {
  const struct curl_ws_frame* ws_meta;
  char* buffer = malloc(buffer_size);
  size_t result_len;
  CURLcode res = curl_ws_recv(http_handle, buffer, buffer_size, &result_len, &ws_meta);

  struct WSResult* result = malloc(sizeof(struct WSResult));
  result->buffer_size = result_len;
  result->buffer = buffer;
  result->res = (int) res;
  //ws_meta will be null if the recv is not successful, so don't try reading it otherwise
  if (res == CURLE_OK && ws_meta != NULL) {
    result->flags = ws_meta->flags;
    result->closed = (ws_meta->flags & CURLWS_CLOSE);
    result->is_text = (ws_meta->flags & CURLWS_TEXT);
    result->bytes_left = ws_meta->bytesleft;
  }
  else {
    result->flags = 0;
    result->closed = -1;
    result->is_text = -1;
    result->bytes_left = -1;
  }
  return result;
}

//vssh fork: o curl pode aceitar só um pedaço do quadro e devolver CURLE_AGAIN. Quem chama lê em
//get_websocket_sent quanto foi e manda o resto depois, com as mesmas flags.
static size_t last_sent = 0;
int send_to_websocket(CURL* http_handle, const char* data, int data_len, int flags) {
  last_sent = 0;
  return (int) curl_ws_send(http_handle, data, data_len, &last_sent, 0, flags);
}
int get_websocket_sent() {
  return (int) last_sent;
}

//vssh fork: o subprotocolo que o servidor escolheu, ou NULL. A resposta 101 fica com o curl como
//cabeçalho informativo.
const char* get_websocket_protocol(CURL* http_handle) {
  struct curl_header* header;
  if (curl_easy_header(http_handle, "Sec-WebSocket-Protocol", 0, CURLH_HEADER | CURLH_1XX, -1, &header) != CURLHE_OK) {
    return NULL;
  }
  return header->value;
}

void websocket_set_options(CURL* http_handle) {
  struct RequestInfo *request_info = get_request_info(http_handle);
  curl_easy_setopt(http_handle, CURLOPT_CONNECT_ONLY, 2L);
}

int get_result_size (const struct WSResult* result) {
  return result->buffer_size;
}
char* get_result_buffer (const struct WSResult* result) {
  return result->buffer;
}
int get_result_code (const struct WSResult* result) {
  return result->res;
}
int get_result_closed (const struct WSResult* result) {
  return result->closed;
}
int get_result_bytes_left (const struct WSResult* result) {
  return result->bytes_left;
}
int get_result_is_text (const struct WSResult* result) {
  return result->is_text;
}
int get_result_flags (const struct WSResult* result) {
  return result->flags;
}
