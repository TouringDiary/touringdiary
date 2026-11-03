import { CITY_GENERATOR_BUSY_MESSAGE } from './magicCityCoreSections';

export async function runGuardedCityGeneratorAction<T>(input: {
  isRunActive: () => boolean;
  addLog: (message: string) => void;
  onComplete?: () => void;
  run: () => Promise<T>;
}): Promise<T | 'busy'> {
  if (input.isRunActive()) {
    input.addLog(CITY_GENERATOR_BUSY_MESSAGE);
    return 'busy';
  }
  const result = await input.run();
  if (result !== 'busy' && input.onComplete) input.onComplete();
  return result;
}
