import * as officialReactDOM from '@floating-ui/react-dom';

import * as web from '../packages/floating-ui/src/index.web';

test('the Web entry delegates the entire positioning surface to React DOM', () => {
  const namedExports = Object.keys(officialReactDOM).filter((name) => name !== 'default');
  expect(Object.keys(web).sort()).toEqual(namedExports.sort());
  for (const name of namedExports) {
    expect(Reflect.get(web, name)).toBe(Reflect.get(officialReactDOM, name));
  }
});
