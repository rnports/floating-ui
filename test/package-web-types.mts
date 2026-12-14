import {
  computePosition as officialCompute,
  useFloating as useOfficialFloating,
} from '@floating-ui/react-dom';
import { computePosition, useFloating } from '@rnports/floating-ui';

const compute: typeof officialCompute = computePosition;
const usePosition: typeof useOfficialFloating = useFloating;

void compute(document.createElement('button'), document.createElement('div'), {
  strategy: 'fixed',
});
void usePosition;
