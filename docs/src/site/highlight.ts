import bash from 'refractor/bash';
import { refractor } from 'refractor/core';
import tsx from 'refractor/tsx';

refractor.register(bash);
refractor.register(tsx);

export type Token = ReturnType<typeof refractor.highlight>['children'][number];

export const highlightCode = (code: string, language: 'bash' | 'tsx') =>
  refractor.highlight(code, language).children;
