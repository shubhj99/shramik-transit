'use client'
import { saveCsv } from '../../lib/export'

const items = [
  ['The decision','Approve a 90-day pilot at three Chakan plants. Establish a verified cost per completed worker ride and a repeatable path to a park-wide transport pool.'],
  ['Why it matters','Factory shifts start before many public services run. Worker catchments, contractor rosters and variable occupancy leave plants with fragmented vendor bills and weak service evidence.'],
  ['What changes','Pool landmark hubs across plants with overlapping shifts. Drivers record boarding offline, workers show rotating passes, dispatch verifies night escorts, and plant HR reconciles attendance to the subsidy ledger.'],
  ['Pilot economics','At 13 seats, 85% occupancy and ₹55 per ride, model gross ride value of about ₹608 per trip. With ₹55 and an 80% employer share, the split is ₹44 employer and ₹11 worker before plant-specific rules. Primary metrics are verified occupancy, cost per worker ride, on-time gate arrival and escort compliance.'],
  ['Why Shramik','Tenant-scoped cross-factory dispatch, recurring shift data, attendance-linked reconciliation and night-shift controls put operations and settlement in one workflow.'],
  ['Pilot kickoff','Nominate leads from plant HR, security and transport. Bring two weeks of de-identified shift, attendance and route totals to set the baseline.'],
]
export default function Brief() {
  return <div className="brief"><div className="row no-print section" style={{justifyContent:'end',marginBottom:16}}><button onClick={() => window.print()}>Print / PDF</button><button onClick={() => saveCsv('shramik-executive-brief.csv',[['Section','Detail'],...items])}>Export CSV</button></div><article><header><p className="eyebrow">Chakan MIDC / Executive brief</p><h1>Industrial commute, verified at the gate</h1></header>
    <div className="grid four">{[['90 days','Pilot window'],['3 plants','Initial cohort'],['1,500','Worker target'],['85%','Occupancy target']].map(([value,label]) => <div className="panel kpi" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    {items.map(([title,body]) => <section key={title}><h2>{title}</h2><p className="muted">{body}</p></section>)}<p className="muted">Pilot outcomes and economics are scenario targets. Contact the project owner through the repository to coordinate an introduction.</p></article></div>
}
