import { financialScenarioSchema, type FinancialScenario } from '@shramik/shared-types'

export const baseline: FinancialScenario = {clusters: 5, factoriesPerCluster: 8, workersPerFactory: 375, saasFee: 250, takeRate: .15, occupancy: .85, evMix: .4, wacc: .20, exitMultiple: 8}
export const assumptions = {seats: 13, tripKm: 19, farePerRide: 55, ridesPerWorkerMonth: 36, employerShare: .8, driverCostPerKm: 12, dieselEnergyCostPerKm: 8.2, evEnergyCostPerKm: 3.3, vehicleCostPerKm: 5.8, serviceCostPerRide: 2.5, softwareCostPerWorkerMonth: 55, cacPerWorker: 1800, monthlyChurn: .025, terminalGrowth: .045, ventureTargetIrr: .35, taxRate: .25, workingCapitalRevenueShare: .06}
export function project(raw: FinancialScenario) {
  const s = financialScenarioSchema.parse(raw)
  const a = assumptions
  const seatsUsed = a.seats * s.occupancy
  const tripGmv = a.farePerRide * seatsUsed
  const energyPerKm = a.evEnergyCostPerKm * s.evMix + a.dieselEnergyCostPerKm * (1 - s.evMix)
  const fleetCost = (a.driverCostPerKm + energyPerKm + a.vehicleCostPerKm) * a.tripKm
  const vendorTripContribution = tripGmv * (1 - s.takeRate) - fleetCost
  const platformTripContribution = tripGmv * s.takeRate - a.serviceCostPerRide * seatsUsed
  const monthlyGrossPerWorker = s.saasFee - a.softwareCostPerWorkerMonth + a.ridesPerWorkerMonth * (a.farePerRide * s.takeRate - a.serviceCostPerRide)
  const ltv = monthlyGrossPerWorker / a.monthlyChurn
  const baseWorkers = s.clusters * s.factoriesPerCluster * s.workersPerFactory
  let previousWorkingCapital = 0
  const years = [1, 1.75, 2.8, 4.1, 5.6].map((scale, index) => {
    const workers = Math.round(baseWorkers * scale)
    const arr = workers * s.saasFee * 12
    const rides = workers * a.ridesPerWorkerMonth * 12
    const gmv = rides * a.farePerRide
    const revenue = arr + gmv * s.takeRate
    const grossProfit = revenue - workers * a.softwareCostPerWorkerMonth * 12 - rides * a.serviceCostPerRide
    const research = 18000000 * 1.3 ** index
    const clusterOps = 1250000 * s.clusters * scale
    const administration = 9000000 * 1.26 ** index
    const ebitda = grossProfit - research - clusterOps - administration
    const capex = revenue * .036
    const depreciation = revenue * .021
    const cashTax = Math.max(0, ebitda - depreciation) * a.taxRate
    const workingCapital = revenue * a.workingCapitalRevenueShare
    const changeWorkingCapital = workingCapital - previousWorkingCapital
    previousWorkingCapital = workingCapital
    const fcf = ebitda - cashTax - capex - changeWorkingCapital
    return {year: 'FY' + (27 + index), workers, arr, gmv, revenue, grossProfit, grossMargin: grossProfit / revenue * 100,
      research, clusterOps, administration, ebitda, capex, depreciation, cashTax, changeWorkingCapital, fcf}
  })
  const final = years.at(-1)!
  function dcf(rate: number, growth: number, multiple: number) {
    if (rate <= growth) return null
    const explicit = years.reduce((sum, year, i) => sum + year.fcf / (1 + rate) ** (i + 1), 0)
    const discount = (1 + rate) ** years.length
    return {gordon: final.fcf > 0 ? explicit + final.fcf * (1 + growth) / (rate - growth) / discount : null, multiple: explicit + final.arr * multiple / discount}
  }
  return {years, dcf, valuation: dcf(s.wacc, a.terminalGrowth, s.exitMultiple)!, venture: final.arr * s.exitMultiple / (1 + a.ventureTargetIrr) ** years.length,
    comparable: [6, 8, 10].map(multiple => ({multiple, enterpriseValue: years[1].arr * multiple})),
    unit: {seatsUsed, tripGmv, fleetCost, platformTripContribution, vendorTripContribution, revenuePerSeatKm: tripGmv / (a.seats * a.tripKm),
      driverCostPerKm: a.driverCostPerKm, energyPerKm, fareEmployer: a.farePerRide * a.employerShare, fareWorker: a.farePerRide * (1 - a.employerShare),
      monthlyGrossPerWorker, cac: a.cacPerWorker, ltv, ltvCac: ltv / a.cacPerWorker, payback: monthlyGrossPerWorker > 0 ? a.cacPerWorker / monthlyGrossPerWorker : null}}
}
export const inr = (value: number | null) => value === null ? 'N/M' : new Intl.NumberFormat('en-IN', {style: 'currency', currency: 'INR', maximumFractionDigits: 0}).format(value)
export const crore = (value: number | null) => value === null ? 'N/M' : '₹' + (value / 10000000).toFixed(2) + ' Cr'
