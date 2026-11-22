import './style.css'
import 'leaflet/dist/leaflet.css'
import { Shell } from './shell'

export const metadata = {title: 'Shramik Transit', description: 'Industrial commute operations and investment analysis'}
export default function Layout({children}: {children: React.ReactNode}) {
  return <html lang="en"><body><Shell>{children}</Shell></body></html>
}
