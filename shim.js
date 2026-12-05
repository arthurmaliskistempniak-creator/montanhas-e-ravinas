// shim.js — compatibilidade p/ navegadores antigos/mobile. Carrega ANTES do jogo.
(function () {
  'use strict';
  if (!Object.hasOwn) Object.hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  if (!Array.prototype.at) Object.defineProperty(Array.prototype, 'at', { configurable: true, writable: true, value: function (i) { return this[i < 0 ? this.length + i : i]; } });
  [window.Element, window.DocumentFragment].forEach(function (T) {
    if (T && !T.prototype.replaceChildren) T.prototype.replaceChildren = function () { while (this.firstChild) this.removeChild(this.firstChild); this.append.apply(this, arguments); };
  });
})();
