import {createRoot} from 'react-dom/client';
import '@fontsource-variable/vazirmatn';
import './fonts.css';
import App from './App.tsx';
import './index.css';

// Warm up Peyda and Vazirmatn faces early so Canvas2D text never falls back on frame 0.
if (typeof document !== 'undefined' && 'fonts' in document) {
  void Promise.allSettled([
    document.fonts.load('800 18px "Peyda"'),
    document.fonts.load('900 24px "Peyda"'),
    document.fonts.load('400 16px "Vazirmatn Variable"'),
    document.fonts.load('800 16px "Vazirmatn Variable"'),
  ]);
}

createRoot(document.getElementById('root')!).render(<App />);
