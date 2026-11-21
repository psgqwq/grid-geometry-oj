import { node } from './core.js';

const shell = document.querySelector('#app');
const webAdmin = location.pathname.endsWith('/admin/');
const admin = webAdmin || location.pathname === '/admin';
if (!admin) document.querySelector('#practice-link').setAttribute('aria-current', 'page');
if (webAdmin) {
  document.querySelector('.brand').href = '../';
  document.querySelector('#practice-link').href = '../';
}

try {
  if (admin) await (await import('./admin.js')).mountAdmin(shell, { alreadyAuthenticated: webAdmin });
  else await (await import('./workspace.js')).mountWorkspace(shell);
} catch (error) {
  shell.replaceChildren(node('p', 'loading error', error.message || '无法打开工作台。'));
} finally {
  shell.removeAttribute('aria-busy');
}
