'use strict';
// A small XMLHttpRequest for the shared Royal client (src/pkjs/royal.js), which
// was written for the Pebble phone app. Requests go through the same `http`
// function as everything else in this app, so they keep its pauses.

function makeXhr(http) {
  return class XMLHttpRequest {
    constructor() {
      this.status = 0;
      this.responseText = '';
      this.timeout = 0;
      this.onload = null;
      this.onerror = null;
      this.ontimeout = null;
      this._headers = {};
    }

    open(method, url) {
      this._method = method;
      this._url = url;
    }

    setRequestHeader(name, value) {
      this._headers[name] = value;
    }

    send(body) {
      let done = false;
      let timer = null;
      const finish = (fn) => {
        if (done) {
          return;
        }
        done = true;
        if (timer) {
          clearTimeout(timer);
        }
        if (fn) {
          fn.call(this);
        }
      };
      if (this.timeout > 0) {
        timer = setTimeout(() => finish(this.ontimeout || this.onerror), this.timeout);
      }
      Promise.resolve()
        .then(() => http(this._url, {method: this._method, headers: this._headers, body: body === null ? undefined : body}))
        .then((res) => {
          this.status = res.status;
          this.responseText = res.text;
          finish(this.onload);
        }, () => finish(this.onerror));
    }
  };
}

module.exports = {makeXhr};
