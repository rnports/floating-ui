import KeyboardDemo from '../demos/KeyboardDemo';
import DocsShell from '../site/DocsShell';
import { siteMetadata } from '../site/siteRoutes';

export default function Route() {
  return (
    <DocsShell page="keyboard">
      <KeyboardDemo />
    </DocsShell>
  );
}

export function generateMetadata() {
  return siteMetadata('keyboard');
}
