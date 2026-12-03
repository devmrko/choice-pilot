import { createInterface } from 'node:readline/promises'
const input = createInterface({ input: process.stdin, output: process.stdout })
try {
  console.log('Choice Pilot demo: no commands or files will be changed.')
  console.log('How should this demo continue?')
  console.log('Reason: Check the first automatic choice.')
  console.log('1. Stop')
  console.log('2. Continue (Recommended)')
  const first = await input.question('Select a number: ')
  console.log(`DEMO_RESULT_1=${first.trim()}`)
  console.log('Which demo result should be selected?')
  console.log('Reason: Finish the automatic choice demo.')
  console.log('1. Finish (Recommended)')
  console.log('2. Cancel')
  const second = await input.question('Select a number: ')
  console.log(`DEMO_RESULT_2=${second.trim()}`)
  console.log(first.trim() === '2' && second.trim() === '1' ? 'DEMO_PASS' : 'DEMO_FAIL')
} finally { input.close() }
