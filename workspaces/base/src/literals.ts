// The literals of the package get their FQNs here (the literal files hold only their
// lists): their texts are under these FQNs, and they are `literal` stereotypes.
import { defineLiteral } from '@leyyo/core';
import { RealRunKindItems } from './real-run-kind.ts';
import { RealRunResultItems } from './real-run-result.ts';

defineLiteral(RealRunKindItems, 'leyyo.test.RealRunKind');
defineLiteral(RealRunResultItems, 'leyyo.test.RealRunResult');
