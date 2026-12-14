import Gallery from '../demos/Gallery';
import DocsShell from '../site/DocsShell';
import { siteMetadata } from '../site/siteRoutes';

export default function Route() {
  return (
    <DocsShell page="demos">
      <Gallery />
    </DocsShell>
  );
}

export function generateMetadata() {
  return siteMetadata('demos');
}
