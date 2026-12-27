// Loaded into Node.js before the project. Moves the clock to TRAVEL_TO; it goes on running from there.
const vm = require('node:vm')
const { syncBuiltinESMExports } = require('node:module')

// Also run as text inside of other contexts, so it can use nothing from this file.
function move(shift) {
  const Real = globalThis.Date
  const now = () => Real.now() + shift
  class TravelDate extends Real {
    constructor(...args) {
      if (args.length) super(...args)
      else super(now())
    }
    static now() { return now() }
  }
  // Dates made before this point, or by the real Date, still count as dates.
  Object.defineProperty(TravelDate, Symbol.hasInstance, { value: (one) => one instanceof Real })
  globalThis.Date = new Proxy(TravelDate, { apply: () => new Real(now()).toString() })
}

const to = Number(process.env.TRAVEL_TO)
if (process.env.TRAVEL_TO && Number.isFinite(to)) {
  const shift = to - Date.now()
  move(shift)
  // Jest runs each test file in a context of its own, which has its own Date.
  const create = vm.createContext
  vm.createContext = function createContext(...args) {
    const context = create.apply(this, args)
    vm.runInContext(`(${move})(${shift})`, context)
    return context
  }
  syncBuiltinESMExports()
}
