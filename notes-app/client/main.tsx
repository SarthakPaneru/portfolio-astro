import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './app.css';

// The sign-in page shares this stylesheet but has no #app.
const root = document.getElementById('app');
if (root) createRoot(root).render(<App />);
