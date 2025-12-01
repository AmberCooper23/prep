// Secure Scientific Calculator: tokenizer + shunting-yard + RPN evaluator
(() => {
  'use strict';

  const exprInput = document.getElementById('expr');
  const resultEl = document.getElementById('result');
  const errorEl = document.getElementById('error');
  const degToggle = document.getElementById('degToggle');
  const helpText = document.getElementById('helpText');

  let lastAns = null;

  // Allowed tokens and patterns
  const MAX_LEN = 500; // prevent excessive input
  const FUNC = new Set(['sin','cos','tan','asin','acos','atan','ln','log','sqrt']);
  const CONST = Object.freeze({ 'pi': Math.PI, 'e': Math.E });
  const OPS = Object.freeze({
    '+': { prec: 2, assoc: 'L', arity: 2 },
    '-': { prec: 2, assoc: 'L', arity: 2 },
    '*': { prec: 3, assoc: 'L', arity: 2 },
    '/': { prec: 3, assoc: 'L', arity: 2 },
    '^': { prec: 4, assoc: 'R', arity: 2 },
    'u-': { prec: 5, assoc: 'R', arity: 1 } // unary minus
  });

  function toRadians(x) { return x * Math.PI / 180; }
  function toDegrees(x) { return x * 180 / Math.PI; }

  // Safe math functions (finite-domain checks)
  const SAFE = {
    sin: x => Math.sin(degToggle.checked ? toRadians(x) : x),
    cos: x => Math.cos(degToggle.checked ? toRadians(x) : x),
    tan: x => Math.tan(degToggle.checked ? toRadians(x) : x),
    asin: x => {
      if (x < -1 || x > 1) throw new Error('asin domain is [-1, 1]');
      const r = Math.asin(x);
      return degToggle.checked ? toDegrees(r) : r;
    },
    acos: x => {
      if (x < -1 || x > 1) throw new Error('acos domain is [-1, 1]');
      const r = Math.acos(x);
      return degToggle.checked ? toDegrees(r) : r;
    },
    atan: x => {
      const r = Math.atan(x);
      return degToggle.checked ? toDegrees(r) : r;
    },
    ln: x => {
      if (x <= 0) throw new Error('ln domain is (0, ∞)');
      return Math.log(x);
    },
    log: x => {
      if (x <= 0) throw new Error('log10 domain is (0, ∞)');
      return Math.log10(x);
    },
    sqrt: x => {
      if (x < 0) throw new Error('sqrt domain is [0, ∞)');
      return Math.sqrt(x);
    }
  };

  // Basic allowlist to quickly reject invalid characters
  const ALLOW_CHARS = /^[0-9a-zA-Z+\-*/^().,\s]*$/;

  function showError(msg) {
    errorEl.textContent = msg || '';
  }
  function showResult(val) {
    resultEl.textContent = val === null || val === undefined ? '' : String(val);
  }

  function sanitizeInput(raw) {
    // Trim and normalize commas to decimal points if present
    let s = (raw || '').trim();
    if (!ALLOW_CHARS.test(s)) {
      throw new Error('Invalid characters in expression');
    }
    // Convert commas optionally to decimal separators if isolated
    s = s.replace(/,/g, '');
    if (s.length > MAX_LEN) {
      throw new Error('Expression too long');
    }
    return s;
  }

  // Tokenizer: numbers, names, operators, parentheses
  function tokenize(s) {
    const tokens = [];
    let i = 0;
    const push = t => tokens.push(t);

    while (i < s.length) {
      const ch = s[i];

      if (/\s/.test(ch)) { i++; continue; }

      // Number: digits with optional decimal point
      if (/[0-9.]/.test(ch)) {
        let start = i;
        let dotCount = (ch === '.') ? 1 : 0;
        i++;
        while (i < s.length && /[0-9.]/.test(s[i])) {
          if (s[i] === '.') {
            dotCount++;
            if (dotCount > 1) throw new Error('Invalid number format');
          }
          i++;
        }
        const numStr = s.slice(start, i);
        if (numStr === '.' || numStr === '') throw new Error('Invalid number');
        push({ type: 'num', value: parseFloat(numStr) });
        continue;
      }

      // Name: functions or constants (letters only)
      if (/[a-zA-Z]/.test(ch)) {
        let start = i;
        i++;
        while (i < s.length && /[a-zA-Z]/.test(s[i])) i++;
        const name = s.slice(start, i).toLowerCase();
        if (FUNC.has(name)) {
          push({ type: 'func', value: name });
        } else if (name in CONST) {
          push({ type: 'num', value: CONST[name] });
        } else {
          throw new Error(`Unknown token: ${name}`);
        }
        continue;
      }

      // Parentheses
      if (ch === '(' || ch === ')') {
        push({ type: 'paren', value: ch });
        i++;
        continue;
      }

      // Operators
      if ('+-*/^'.includes(ch)) {
        push({ type: 'op', value: ch });
        i++;
        continue;
      }

      throw new Error(`Unexpected character: ${ch}`);
    }
    return tokens;
  }

  // Convert tokens to RPN using shunting-yard, with unary minus handling
  function toRPN(tokens) {
    const output = [];
    const stack = [];
    let prev = null;

    for (let t of tokens) {
      if (t.type === 'num') {
        output.push(t);
      } else if (t.type === 'func') {
        stack.push(t); // functions go to operator stack
      } else if (t.type === 'op') {
        let op = t.value;

        // Detect unary minus: at start, or after operator or '('
        if (op === '-' && (prev === null || prev.type === 'op' || (prev.type === 'paren' && prev.value === '(') || prev.type === 'func')) {
          op = 'u-';
        }

        const tOp = { type: 'op', value: op };
        while (stack.length) {
          const top = stack[stack.length - 1];
          if (top.type === 'func') {
            output.push(stack.pop());
          } else if (top.type === 'op') {
            const o1 = OPS[op], o2 = OPS[top.value];
            if (!o2) break;
            const cond = (o1.assoc === 'L' && o1.prec <= o2.prec) || (o1.assoc === 'R' && o1.prec < o2.prec);
            if (cond) {
              output.push(stack.pop());
            } else {
              break;
            }
          } else {
            break;
          }
        }
        stack.push(tOp);
      } else if (t.type === 'paren' && t.value === '(') {
        stack.push(t);
      } else if (t.type === 'paren' && t.value === ')') {
        let foundLeft = false;
        while (stack.length) {
          const top = stack.pop();
          if (top.type === 'paren' && top.value === '(') {
            foundLeft = true;
            break;
          } else {
            output.push(top);
          }
        }
        if (!foundLeft) throw new Error('Mismatched parentheses');
        // If a function is on top, pop it to output
        if (stack.length && stack[stack.length - 1].type === 'func') {
          output.push(stack.pop());
        }
      } else {
        throw new Error('Invalid token sequence');
      }
      prev = t;
    }

    while (stack.length) {
      const top = stack.pop();
      if (top.type === 'paren') throw new Error('Mismatched parentheses');
      output.push(top);
    }
    return output;
  }

  // Evaluate RPN
  function evalRPN(rpn) {
    const st = [];
    for (let t of rpn) {
      if (t.type === 'num') {
        st.push(t.value);
      } else if (t.type === 'func') {
        if (st.length < 1) throw new Error(`Function ${t.value} missing argument`);
        const x = st.pop();
        const fn = SAFE[t.value];
        if (!Number.isFinite(x)) throw new Error('Non-finite input');
        const r = fn(x);
        if (!Number.isFinite(r)) throw new Error('Result not finite');
        st.push(r);
      } else if (t.type === 'op') {
        const op = t.value;
        if (op === 'u-') {
          if (st.length < 1) throw new Error('Unary minus missing operand');
          const a = st.pop();
          st.push(-a);
        } else {
          if (st.length < 2) throw new Error(`Operator ${op} missing operands`);
          const b = st.pop();
          const a = st.pop();
          let r;
          switch (op) {
            case '+': r = a + b; break;
            case '-': r = a - b; break;
            case '*': r = a * b; break;
            case '/':
              if (b === 0) throw new Error('Division by zero');
              r = a / b; break;
            case '^': r = Math.pow(a, b); break;
            default: throw new Error(`Unknown operator ${op}`);
          }
          if (!Number.isFinite(r)) throw new Error('Result not finite');
          st.push(r);
        }
      } else {
        throw new Error('Invalid RPN token');
      }
    }
    if (st.length !== 1) throw new Error('Invalid expression');
    return st[0];
  }

  function evaluateExpression(raw) {
    const s = sanitizeInput(raw);
    if (s === '') return '';
    const tokens = tokenize(s);
    const rpn = toRPN(tokens);
    const val = evalRPN(rpn);
    lastAns = val;
    return val;
  }

  // UI wiring
  function insertAtCursor(text) {
    const start = exprInput.selectionStart ?? exprInput.value.length;
    const end = exprInput.selectionEnd ?? exprInput.value.length;
    const before = exprInput.value.slice(0, start);
    const after = exprInput.value.slice(end);
    exprInput.value = before + text + after;
    const newPos = start + text.length;
    exprInput.setSelectionRange(newPos, newPos);
    exprInput.focus();
  }

  document.querySelectorAll('button').forEach(btn => {
    const key = btn.getAttribute('data-key');
    const action = btn.getAttribute('data-action');

    if (key) {
      btn.addEventListener('click', () => {
        if (FUNC.has(key)) {
          insertAtCursor(`${key}(`);
        } else if (key === 'pi' || key === 'e') {
          insertAtCursor(key);
        } else {
          insertAtCursor(key);
        }
      });
    } else if (action) {
      if (action === 'clear') {
        btn.addEventListener('click', () => {
          exprInput.value = '';
          showResult('');
          showError('');
        });
      }
      if (action === 'backspace') {
        btn.addEventListener('click', () => {
          const start = exprInput.selectionStart ?? exprInput.value.length;
          const end = exprInput.selectionEnd ?? exprInput.value.length;
          if (start !== end) {
            const before = exprInput.value.slice(0, start);
            const after = exprInput.value.slice(end);
            exprInput.value = before + after;
            exprInput.setSelectionRange(start, start);
          } else if (start > 0) {
            const before = exprInput.value.slice(0, start - 1);
            const after = exprInput.value.slice(start);
            exprInput.value = before + after;
            exprInput.setSelectionRange(start - 1, start - 1);
          }
          exprInput.focus();
        });
      }
      if (action === 'evaluate') {
        btn.addEventListener('click', onEvaluate);
      }
      if (action === 'help') {
        btn.addEventListener('click', () => {
          const hidden = helpText.hasAttribute('hidden');
          if (hidden) helpText.removeAttribute('hidden');
          else helpText.setAttribute('hidden', '');
        });
      }
      if (action === 'ans') {
        btn.addEventListener('click', () => {
          if (lastAns !== null) insertAtCursor(String(lastAns));
        });
      }
      if (action === 'copy') {
        btn.addEventListener('click', async () => {
          const val = resultEl.textContent;
          if (val) {
            try {
              await navigator.clipboard.writeText(val);
              showError('');
            } catch {
              showError('Copy failed');
            }
          }
        });
      }
    }
  });

  function onEvaluate() {
    showError('');
    try {
      const val = evaluateExpression(exprInput.value);
      showResult(val);
    } catch (e) {
      showResult('');
      showError(e.message || 'Error');
    }
  }

  exprInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onEvaluate();
    }
  });

  // Initial state
  showResult('');
  showError('');
})();
