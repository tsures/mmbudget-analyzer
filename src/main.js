import './styles.css';

const container = document.getElementById('root');

function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}

function showStartupError(error) {
  console.error('Personal Finance Intelligence startup failed:', error);
  const heading = document.createElement('h2');
  heading.textContent = 'טעינת האפליקציה נכשלה';
  const note = document.createElement('p');
  note.textContent = 'הנתונים המקומיים לא נמחקו. העתק את הודעת השגיאה לצורך אבחון.';
  const message = document.createElement('pre');
  message.textContent = errorText(error);
  message.dir = 'ltr';
  message.style.whiteSpace = 'pre-wrap';
  message.style.overflowWrap = 'anywhere';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'button';
  retry.textContent = 'טעינה מחדש';
  retry.addEventListener('click', () => window.location.reload());
  const panel = document.createElement('section');
  panel.className = 'panel';
  panel.style.margin = '24px';
  panel.setAttribute('role', 'alert');
  panel.append(heading, note, message, retry);
  container.replaceChildren(panel);
}

async function start() {
  try {
    // Catch failed imports (including mismatched exports) rather than leaving a blank page.
    const [{default: React}, {createRoot}, {createApp}, {services}] = await Promise.all([
      import('react'), import('react-dom/client'), import('./app.js'), import('./services.js')
    ]);
    const App = createApp(React, services);
    class ErrorBoundary extends React.Component {
      constructor(props) { super(props); this.state = {error: null}; }
      static getDerivedStateFromError(error) { return {error: errorText(error)}; }
      componentDidCatch(error, info) { console.error('Finance render failed:', error, info); }
      render() {
        if (this.state.error === null) return this.props.children;
        const h = React.createElement;
        return h('section', {className:'panel', role:'alert', style:{margin:24}},
          h('h2', null, 'הצגת האפליקציה נכשלה'),
          h('p', null, 'הנתונים המקומיים לא נמחקו. העתק את הודעת השגיאה לצורך אבחון.'),
          h('pre', {dir:'ltr',style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}, this.state.error),
          h('button', {type:'button',className:'button',onClick:()=>window.location.reload()}, 'טעינה מחדש'));
      }
    }
    createRoot(container).render(React.createElement(ErrorBoundary, null, React.createElement(App)));
  } catch (error) {
    showStartupError(error);
  }
}

void start();
