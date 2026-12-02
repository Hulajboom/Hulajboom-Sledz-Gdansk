/**
 * Mała atrapa DOM-u do testów widoków bez przeglądarki i bez dodatkowych paczek. Umie tylko
 * to, czego używają dom.js i widoki profilu: elementy, atrybuty, tekst, zdarzenia, proste
 * selektory (`tag`, `.klasa`, `#id`, `[atr]`, `[atr="wartość"]` i ich połączenia) oraz
 * rozwijanie `<details>` kliknięciem w `<summary>`.
 */

const BOOLEAN_PROPS = ['hidden', 'disabled', 'open'];

class FakeNode extends EventTarget {
  parentNode = null;
}

class FakeText extends FakeNode {
  constructor(text) {
    super();
    this.data = String(text);
  }

  get textContent() { return this.data; }
}

export class FakeElement extends FakeNode {
  constructor(tagName, ownerDocument) {
    super();
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.attributes = new Map();
    this.childNodes = [];
    this.checked = false;
    this._value = '';
    if (this.tagName === 'SUMMARY') {
      this.addEventListener('click', () => {
        if (this.parentNode?.tagName === 'DETAILS') this.parentNode.open = !this.parentNode.open;
      });
    }
  }

  get children() { return this.childNodes.filter((node) => node instanceof FakeElement); }
  get firstElementChild() { return this.children[0] ?? null; }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  get parentElement() { return this.parentNode instanceof FakeElement ? this.parentNode : null; }
  get nextElementSibling() {
    const siblings = this.parentElement?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  get id() { return this.getAttribute('id') ?? ''; }
  get className() { return this.getAttribute('class') ?? ''; }
  get classList() {
    const names = () => this.className.split(/\s+/).filter(Boolean);
    const set = (list) => this.setAttribute('class', list.join(' '));
    return {
      contains: (name) => names().includes(name),
      add: (...added) => set([...new Set([...names(), ...added])]),
      remove: (...removed) => set(names().filter((name) => !removed.includes(name))),
      toggle: (name, force = !names().includes(name)) => {
        set(force ? [...new Set([...names(), name])] : names().filter((entry) => entry !== name));
        return force;
      },
    };
  }

  get value() { return this._value; }

  set value(next) { this._value = String(next); }

  get textContent() { return this.childNodes.map((node) => node.textContent).join(''); }
  set textContent(text) { this.replaceChildren(String(text)); }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === 'value') this._value = String(value);
  }

  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }

  append(...nodes) {
    for (const node of nodes) {
      const child = node instanceof FakeNode ? node : new FakeText(node);
      child.parentNode?.removeChild?.(child);
      child.parentNode = this;
      this.childNodes.push(child);
    }
  }

  removeChild(child) {
    this.childNodes = this.childNodes.filter((node) => node !== child);
    child.parentNode = null;
  }

  replaceChildren(...nodes) {
    for (const node of this.childNodes) node.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }

  focus() { this.ownerDocument.activeElement = this; }
  click() { this.dispatchEvent(new Event('click', { bubbles: true })); }

  /** Wpisanie tekstu w pole, jak zrobiłby to użytkownik. */
  type(text) {
    this.value = text;
    this.dispatchEvent(new Event('input'));
  }

  /** Kliknięcie pola wyboru albo opcji, a w `<select>` wybór wartości. */
  pick(value) {
    if (this.tagName === 'SELECT') this.value = value;
    else if (this.getAttribute('type') === 'checkbox') this.checked = !this.checked;
    else this.checked = true;
    this.dispatchEvent(new Event('change'));
  }

  *descendants() {
    for (const child of this.children) {
      yield child;
      yield* child.descendants();
    }
  }

  querySelectorAll(selector) {
    const matchers = selector.split(',').map((part) => compile(part.trim()));
    return [...this.descendants()].filter((element) => matchers.some((match) => match(element)));
  }

  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }

  closest(selector) {
    const match = compile(selector);
    for (let node = this; node; node = node.parentNode) if (node instanceof FakeElement && match(node)) return node;
    return null;
  }
}

for (const name of BOOLEAN_PROPS) {
  Object.defineProperty(FakeElement.prototype, name, {
    get() { return this.hasAttribute(name); },
    set(on) { if (on) this.setAttribute(name, ''); else this.removeAttribute(name); },
  });
}

/** Jeden selektor złożony bez spacji, np. `input[type="radio"].klasa`. */
function compile(selector) {
  const parts = [...selector.matchAll(/([a-z][a-z0-9]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/gi)];
  return (element) => parts.every(([, tag, cls, id, attr, value]) => {
    if (tag) return element.tagName === tag.toUpperCase();
    if (cls) return element.classList.contains(cls);
    if (id) return element.id === id;
    if (value === undefined) return element.hasAttribute(attr);
    return element.getAttribute(attr) === value;
  });
}

/**
 * Instaluje atrapy `document`, `localStorage`, `sessionStorage`, `history` i `fetch`. Zwraca funkcję sprzątającą.
 * @param {{ fetch?: typeof fetch }} [options]
 */
export function installFakeDom({ fetch } = {}) {
  const saved = Object.fromEntries(['document', 'localStorage', 'sessionStorage', 'history', 'fetch']
    .map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const document = {
    activeElement: null,
    createElement: (tag) => new FakeElement(tag, document),
    createElementNS: (_ns, tag) => new FakeElement(tag, document),
    documentElement: { lang: 'pl' },
    head: null,
    body: null,
    querySelectorAll: () => [],
    getElementById: (id) => [...document.body.descendants()].find((element) => element.id === id) ?? null,
  };
  document.head = document.createElement('head');
  document.body = document.createElement('body');
  const store = new Map();
  const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  define('document', document);
  define('localStorage', {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  });
  define('sessionStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  define('history', { pushState() {}, replaceState() {}, back() {} });
  define('fetch', fetch ?? (async () => new Response('{}', { status: 404 })));
  return () => {
    for (const [name, descriptor] of Object.entries(saved)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  };
}
