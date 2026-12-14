import DocsShell from '../site/DocsShell';
import Documentation from '../site/Documentation';
import { siteMetadata } from '../site/siteRoutes';

export default function Route() {
  return (
    <DocsShell page="docs">
      <Documentation />
    </DocsShell>
  );
}

export function generateMetadata() {
  return siteMetadata('docs');
}
