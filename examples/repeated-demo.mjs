import { createInterface } from 'node:readline/promises'
import { setTimeout } from 'node:timers/promises'
const input = createInterface({ input: process.stdin, output: process.stdout })
const answers = []
try {
  for (let turn = 0; turn < 2; turn++) {
    console.log('How should this repeated demo continue?')
    console.log('Reason: Test the same question on a later turn.')
    console.log('1. Continue')
    console.log('2. Cancel')
    answers.push((await input.question('Select a number: ')).trim())
    if (turn === 0) {
      for (let i = 0; i < 6; i++) console.log('Working on the demo task...')
      await setTimeout(6000)
    }
  }
  console.log(answers.every(value => value === '1') ? 'REPEATED_DEMO_PASS' : 'REPEATED_DEMO_FAIL')
} finally { input.close() }
