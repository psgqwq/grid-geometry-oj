import { node } from './core.js';

const mathNS = 'http://www.w3.org/1998/Math/MathML';
const symbols = {
  times: '×', cdot: '·', div: '÷', pm: '±', angle: '∠', perp: '⊥', parallel: '∥',
  triangle: '△', circ: '°', le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠',
  pi: 'π', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', infty: '∞', to: '→',
  leftarrow: '←', rightarrow: '→', imply: '⇒', approx: '≈', equiv: '≡', sim: '∼',
};

function mathNode(tag, text) {
  const element = document.createElementNS(mathNS, tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function math(source, display = false) {
  let index = 0;
  const wrapper = mathNode('math');
  if (display) wrapper.setAttribute('display', 'block');
  wrapper.setAttribute('aria-label', source);

  function group(depth, close) {
    const row = mathNode('mrow');
    while (index < source.length && (!close || source[index] !== '}')) {
      const item = atom(depth);
      let sub, sup;
      while (source[index] === '^' || source[index] === '_') {
        const op = source[index++];
        const arg = atom(depth + 1);
        if (op === '^') sup = arg; else sub = arg;
      }
      if (sub || sup) {
        const script = mathNode(sub && sup ? 'msubsup' : sub ? 'msub' : 'msup');
        script.append(item);
        if (sub) script.append(sub);
        if (sup) script.append(sup);
        row.append(script);
      } else row.append(item);
    }
    if (close && source[index] === '}') index++;
    return row;
  }

  function atom(depth) {
    while (source[index] === ' ') index++;
    if (index >= source.length) return mathNode('mrow');
    const c = source[index++];
    if (depth >= 24) return mathNode('mtext', c);
    if (c === '{') return group(depth + 1, true);
    if (c === '\\') {
      const command = /^[A-Za-z]+/.exec(source.slice(index))?.[0] || source[index] || '';
      index += command.length;
      if (command === 'left' || command === 'right') return atom(depth + 1);
      if (command === 'frac' || command === 'sqrt' || command === 'overline' || command === 'overrightarrow') {
        const element = mathNode(command === 'frac' ? 'mfrac' : command === 'sqrt' ? 'msqrt' : 'mover');
        element.append(atom(depth + 1));
        if (command === 'frac') element.append(atom(depth + 1));
        if (command === 'overline' || command === 'overrightarrow') element.append(mathNode('mo', command === 'overline' ? '¯' : '→'));
        return element;
      }
      return Object.hasOwn(symbols, command) ? mathNode('mo', symbols[command]) : mathNode('mtext', '\\' + command);
    }
    if (/\d/.test(c)) {
      const tail = /^[\d.]*/.exec(source.slice(index))[0];
      index += tail.length;
      return mathNode('mn', c + tail);
    }
    if (/^[a-zA-Z]$/.test(c)) return mathNode('mi', c);
    return mathNode(/[=+\-×≤≥()[\]|,]/.test(c) ? 'mo' : 'mtext', c === '-' ? '−' : c);
  }
  wrapper.append(group(0, false));
  return wrapper;
}

function inline(element, text) {
  const pattern = /\$([^$\n]+)\$([，。、；：？！）》」】]*)|`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;
  let start = 0;
  for (const match of text.matchAll(pattern)) {
    const [token, tex, punctuation, code, strong, emphasis] = match;
    element.append(text.slice(start, match.index));
    if (tex) {
      const formula = math(tex);
      // Browsers can otherwise break a line between MathML and Chinese punctuation.
      if (punctuation) {
        const unit = node('span', 'math-unit');
        unit.append(formula, punctuation);
        element.append(unit);
      } else element.append(formula);
    }
    if (code) element.append(node('code', '', code));
    if (strong) element.append(node('strong', '', strong));
    if (emphasis) element.append(node('em', '', emphasis));
    start = match.index + token.length;
  }
  element.append(text.slice(start));
}

export function markdown(target, source) {
  const lines = source.replace(/\r/g, '').split('\n');
  target.replaceChildren();
  for (let i = 0; i < lines.length;) {
    const line = lines[i++].trim();
    if (!line) continue;
    if (line.startsWith('$$')) {
      const fragments = [line.slice(2)];
      while (!fragments.at(-1).endsWith('$$') && i < lines.length) fragments.push(lines[i++].trim());
      target.append(math(fragments.join(' ').replace(/\$\$$/, ''), true));
      continue;
    }
    if (line.startsWith('```')) {
      const code = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i++]);
      i++;
      const pre = node('pre');
      pre.append(node('code', '', code.join('\n')));
      target.append(pre);
      continue;
    }
    const title = /^(#{1,4})\s+(.*)/.exec(line);
    const listItem = /^([-*]|\d+\.)\s+(.*)/.exec(line);
    if (title) {
      const heading = node('h' + Math.min(6, title[1].length + 2));
      inline(heading, title[2]);
      target.append(heading);
    } else if (listItem) {
      const liPattern = /\d/.test(listItem[1]) ? /^\s*\d+\.\s+(.*)/ : /^\s*[-*]\s+(.*)/;
      const list = node(/\d/.test(listItem[1]) ? 'ol' : 'ul');
      let content = listItem[2];
      while (true) {
        const item = node('li');
        inline(item, content);
        list.append(item);
        const next = liPattern.exec(lines[i] || '');
        if (!next) break;
        content = next[1];
        i++;
      }
      target.append(list);
    } else {
      const paragraph = node(line.startsWith('> ') ? 'blockquote' : 'p');
      const words = [line.replace(/^> /, '')];
      while (i < lines.length && lines[i].trim() && !/^\s*(?:[#>]|[-*]\s|\d+\.\s|\$\$|```)/.test(lines[i])) {
        words.push(lines[i++].trim());
      }
      inline(paragraph, words.join(' '));
      target.append(paragraph);
    }
  }
}
