import Giscus from '@giscus/react';
import { useEffect, useState } from 'react';
import { GISCUS } from '../site.config';

const currentTheme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

export default function Comments() {
  const [theme, setTheme] = useState(currentTheme);

  useEffect(() => {
    const onChange = () => setTheme(currentTheme());
    window.addEventListener('themechange', onChange);
    return () => window.removeEventListener('themechange', onChange);
  }, []);

  return (
    <Giscus
      repo={GISCUS.repo}
      repoId={GISCUS.repoId}
      category={GISCUS.category}
      categoryId={GISCUS.categoryId}
      mapping="pathname"
      strict="1"
      reactionsEnabled="1"
      emitMetadata="0"
      inputPosition="top"
      theme={theme}
      lang="en"
      loading="lazy"
    />
  );
}
