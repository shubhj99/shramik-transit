'use client'
import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { FinancialScenario } from '@shramik/shared-types'
import { assumptions, baseline, crore, inr, project } from '../../lib/finance'
import { saveCsv } from '../../lib/export'

const sliders: Array<[keyof FinancialScenario, string, number, number, number, boolean?]> = [
  ['clusters','Industrial clusters',1,50,1], ['factoriesPerCluster','Factories / cluster',1,30,1], ['workersPerFactory','Workers / factory',50,2000,25],
  ['saasFee','SaaS fee / worker / month (₹)',0,650,10], ['takeRate','Managed ride take-rate',0,.35,.01,true], ['occupancy','Seat occupancy',.3,1,.01,true],
  ['evMix','EV fleet mix',0,1,.01,true], ['wacc','WACC',.06,.45,.01,true], ['exitMultiple','Exit EV / ARR',1,20,.5],
]
export default function Valuation() {
  const [input, setInput] = useState(baseline)
  const model = useMemo(() => project(input), [input])
  function exportModel() {
    saveCsv('shramik-valuation.csv', [
      ['Scenario input','Value'], ...Object.entries(input), [], ['Fixed assumption','Value'], ...Object.entries(assumptions), [],
      ['Unit economics','Value'], ...Object.entries(model.unit).map(([key, value]) => [key, value ?? 'N/M']), [],
      ['Valuation','INR'], ['Gordon growth', model.valuation.gordon ?? 'N/M'], ['Exit multiple', model.valuation.multiple], ['VC method', model.venture],
      ...model.comparable.map(item => ['Comparable ' + item.multiple + 'x', item.enterpriseValue]), [],
      Object.keys(model.years[0]), ...model.years.map(row => Object.values(row)),
    ])
  }
  return <>
    <div className="heading"><div><p className="eyebrow">Investment analysis / FY27–FY31</p><h1>Valuation model</h1><p className="muted lede">Model factory adoption, trip contribution and enterprise value from operating assumptions.</p></div><div className="row no-print"><button onClick={() => setInput(baseline)}>Reset</button><button onClick={() => window.print()}>Print / PDF</button><button className="primary" onClick={exportModel}>Export CSV</button></div></div>
    <section className="grid four" aria-label="Valuation outputs">{[['DCF · Gordon',model.valuation.gordon],['DCF · Exit multiple',model.valuation.multiple],['Venture method',model.venture],['FY31 revenue',model.years[4].revenue]].map(([label,value]) => <div key={label} className="panel kpi"><span className="muted">{label}</span><strong>{crore(value as number | null)}</strong></div>)}</section>
    <div className="grid ops-layout section"><section className="panel stack"><h2>Five-year projection</h2><div className="chart no-print" role="img" aria-label="Revenue, EBITDA and free cash flow over five years, with values below"><ResponsiveContainer width="100%" height="100%"><LineChart data={model.years.map(row => ({...row, revenue: row.revenue / 1e7, ebitda: row.ebitda / 1e7, fcf: row.fcf / 1e7}))}><CartesianGrid stroke="#314255" strokeDasharray="4 4"/><XAxis dataKey="year" stroke="#a5b2c3"/><YAxis stroke="#a5b2c3" width={44}/><Tooltip contentStyle={{background:'#111923'}} formatter={value => Number(value).toFixed(2) + ' Cr'}/><Line name="Revenue" dataKey="revenue" stroke="#F59E0B" strokeWidth={3}/><Line name="EBITDA" dataKey="ebitda" stroke="#10B981" strokeWidth={2}/><Line name="Free cash flow" dataKey="fcf" stroke="#93C5FD" strokeWidth={2}/></LineChart></ResponsiveContainer></div>
      <div className="table"><table><thead><tr><th>Metric</th>{model.years.map(row => <th key={row.year}>{row.year}</th>)}</tr></thead><tbody>{(['workers','arr','gmv','revenue','grossProfit','grossMargin','research','clusterOps','administration','ebitda','capex','cashTax','changeWorkingCapital','fcf'] as const).map(key => <tr key={key}><th scope="row">{key.replace(/[A-Z]/g, char => ' ' + char.toLowerCase())}</th>{model.years.map(row => <td key={row.year} className="mono">{key === 'workers' ? row[key].toLocaleString('en-IN') : key === 'grossMargin' ? row[key].toFixed(1) + '%' : crore(row[key])}</td>)}</tr>)}</tbody></table></div>
    </section><aside className="panel stack"><h2>Scenario inputs</h2>{sliders.map(([key,label,min,max,step,percent]) => <label key={key}><span className="row spread">{label}<output>{percent ? Math.round(input[key] * 100) + '%' : input[key]}</output></span><input type="range" min={min} max={max} step={step} value={input[key]} onChange={event => setInput(current => ({...current, [key]: Number(event.target.value)}))}/></label>)}</aside></div>
    <div className="grid two section"><section className="panel stack"><h2>Unit economics</h2><div className="table"><table><tbody>{[
      ['Gross revenue / available seat-km', inr(model.unit.revenuePerSeatKm)], ['Driver cost / km', inr(model.unit.driverCostPerKm)],
      ['Energy cost / km',inr(model.unit.energyPerKm)], ['Employer / worker fare',inr(model.unit.fareEmployer) + ' / ' + inr(model.unit.fareWorker)],
      ['Vendor contribution / trip', inr(model.unit.vendorTripContribution)], ['Platform contribution / trip',inr(model.unit.platformTripContribution)],
      ['CAC / LTV',inr(model.unit.cac) + ' / ' + inr(model.unit.ltv)], ['LTV : CAC',model.unit.ltvCac.toFixed(2) + '×'],
      ['CAC payback',model.unit.payback === null ? 'N/M' : model.unit.payback.toFixed(1) + ' months'],
    ].map(([label,value]) => <tr key={label}><th scope="row">{label}</th><td className="mono">{value}</td></tr>)}</tbody></table></div></section>
    <section className="panel stack"><h2>Gordon growth sensitivity</h2><div className="table"><table><thead><tr><th>WACC</th>{[.025,.045,.055].map(g => <th key={g}>{(g*100).toFixed(1)}% growth</th>)}</tr></thead><tbody>{[-.02,0,.02].map(offset => <tr key={offset}><th>{((input.wacc + offset) * 100).toFixed(0)}%</th>{[.025,.045,.055].map(g => <td className="mono" key={g}>{crore(model.dcf(input.wacc + offset, g, input.exitMultiple)?.gordon ?? null)}</td>)}</tr>)}</tbody></table></div>
    <p className="muted">Forward ARR comparable scenarios</p><div className="row">{model.comparable.map(item => <span className="mono" key={item.multiple}>{item.multiple}× · {crore(item.enterpriseValue)}</span>)}</div><p className="muted">Illustrative enterprise values. Benchmarks, adoption, tax and cost assumptions require pilot validation.</p></section></div>
  </>
}
