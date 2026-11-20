import { node } from './core.js';

const shell = document.querySelector('#app');
const admin = location.pathname === '/admin';
document.querySelector(admin ? '#admin-link' : '#practice-link').setAttribute('aria-current', 'page');

try {
  if (admin) await (await import('./admin.js')).mountAdmin(shell);
  else await (await import('./workspace.js')).mountWorkspace(shell);
} catch (error) {
  shell.replaceChildren(node('p', 'loading error', error.message || '无法打开工作台。'));
} finally {
  shell.removeAttribute('aria-busy');
}
