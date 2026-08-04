import { maxExercisesForMinutes } from './app/db/program';
console.log('45min strength intermediate:', maxExercisesForMinutes(45, 'strength', null, 'intermediate'));
console.log('45min strength (old 1-arg):  ', maxExercisesForMinutes(45));
