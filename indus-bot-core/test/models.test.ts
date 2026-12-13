import { expect, it } from 'vitest';
import { chooseModel, fallbackModel, parseInstalled } from '../src/models';

it('keeps the 7B model off until a reviewed benchmark allows it', () => {
  const installed = parseInstalled({ models: [{ name: 'qwen2.5:3b' }, { name: 'qwen2.5:7b' }] });
  expect(chooseModel({ INDUS_MODEL_PLAN: 'qwen2.5:7b' }, installed, 'plan').model).toBe('qwen2.5:3b');
  expect(chooseModel({ INDUS_MODEL_PLAN: 'qwen2.5:7b', INDUS_ALLOW_LARGE_MODEL: '1' }, installed, 'plan').model).toBe('qwen2.5:3b');
  expect(chooseModel({ INDUS_MODEL_PLAN: 'qwen2.5:7b', INDUS_ALLOW_LARGE_MODEL: '1', INDUS_ACCEPTANCE_PASSED: '1' }, installed, 'plan').model).toBe('qwen2.5:7b');
  expect(chooseModel({}, installed, 'plan').reason).toContain('production default');
  expect(fallbackModel({ INDUS_MODEL_FALLBACK: 'https://api.openai.com' }, installed)).toBeNull();
  expect(fallbackModel({ INDUS_MODEL_FALLBACK: 'qwen2.5:3b' }, installed)).toBe('qwen2.5:3b');
});
