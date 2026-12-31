// 載入失敗的說明（#325）。一般 script（不是 module），只用舊瀏覽器也看得懂的寫法。
// main.js 畫出第一個畫面後呼叫 zccBooted()；在那之前出錯、讀不到檔或 10 秒沒反應，就把「載入中…」換成說明。
(function () {
  var booted = false;

  function browserName() {
    var ua = navigator.userAgent;
    // Edge、Opera 的字串裡也有 Chrome，要先找它們
    var m = /(Edg|OPR|SamsungBrowser)\/([\d.]+)/.exec(ua) || /(Firefox|FxiOS|CriOS|Chrome)\/([\d.]+)/.exec(ua);
    if (m) {
      var names = { Edg: 'Edge', OPR: 'Opera', SamsungBrowser: 'Samsung Internet', FxiOS: 'Firefox', CriOS: 'Chrome' };
      return (names[m[1]] || m[1]) + ' ' + m[2];
    }
    m = /Version\/([\d.]+).*Safari/.exec(ua);
    if (m) return 'Safari ' + m[1];
    m = /(?:MSIE |rv:)([\d.]+)/.exec(ua);
    if (m && /Trident/.test(ua)) return 'Internet Explorer ' + m[1];
    return ua;
  }

  function show() {
    var box = document.getElementById('app');
    if (booted || !box) return;
    box.innerHTML = '<div role="alert" style="padding:24px"><p><strong>程式沒有載入成功。</strong></p>'
      + '<p>請重新整理；仍然不行請改用新版 Chrome 或 Edge。</p><p></p></div>';
    var last = box.firstChild.lastChild;
    last.textContent = '回報問題時請附上瀏覽器：' + browserName();
  }

  var timer = setTimeout(show, 10000);
  // 第三個參數 true：某個模組檔讀不到時，錯誤只發在 script 元素上、不會往上冒
  window.addEventListener('error', show, true);
  window.addEventListener('unhandledrejection', show);

  window.zccBooted = function () {
    booted = true;
    clearTimeout(timer);
    window.removeEventListener('error', show, true);
    window.removeEventListener('unhandledrejection', show);
  };

  if (!('noModule' in document.createElement('script'))) show();
})();
