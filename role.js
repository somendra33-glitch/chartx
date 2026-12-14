window.CX_ROLE = window.CX_ROLE || (function () { try { return localStorage.getItem('cx.role') === 'admin' ? 'admin' : 'user'; } catch (e) { return 'user'; } })();
