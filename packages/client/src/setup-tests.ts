/**
 * Le socle des tests de rendu : les assertions DOM de jest-dom
 * (`toBeInTheDocument`…) et le démontage après chaque test. testing-library ne
 * démonte seul que si vitest expose ses globales ; ici on le lui dit.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(cleanup);
