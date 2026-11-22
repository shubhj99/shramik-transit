'use client'
import L from 'leaflet'
import { useEffect, useRef } from 'react'
import type { Live, Overview } from '../lib/ops'

export default function FleetMap({data, live}: {data: Overview; live: Live}) {
  const element = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const geometry = useRef<L.LayerGroup | null>(null)
  const vehicles = useRef(new Map<string,L.Marker>())
  const frames = useRef(new Map<string,number>())
  useEffect(() => {
    const current = L.map(element.current!, {preferCanvas: true, scrollWheelZoom: false}).setView([18.752,73.825], 11)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'}).addTo(current)
    geometry.current = L.layerGroup().addTo(current)
    map.current = current
    const handles = frames.current
    const markers = vehicles.current
    return () => {
      for (const frame of handles.values()) cancelAnimationFrame(frame)
      handles.clear();markers.clear();current.remove();map.current = null
    }
  }, [])
  useEffect(() => {
    const group = geometry.current
    if (!group) return
    group.clearLayers()
    for (const point of [...data.stops, ...data.gates]) {
      const tip = document.createElement('span')
      tip.textContent = point.name ?? point.id
      const gate = data.gates.includes(point)
      L.circleMarker([point.lat, point.lng], {radius: gate ? 7 : 5, color: gate ? '#10B981' : '#F59E0B', fillOpacity: .85}).bindTooltip(tip).addTo(group)
    }
    for (const trip of data.trips) {
      const path = trip.corridor?.waypoints.map(point => [point.lat, point.lng] as [number,number]) ?? []
      if (path.length) {
        const color = trip.vehicle.isEv ? '#10B981' : '#F59E0B'
        L.polyline(path,{color,weight:12,opacity:.18,interactive:false}).addTo(group)
        L.polyline(path,{color,weight:3,opacity:.92,interactive:false}).addTo(group)
      }
    }
  }, [data])
  useEffect(() => {
    const current = map.current
    if (!current) return
    const valid = new Set(data.trips.map(trip => trip.id))
    for (const [id,marker] of vehicles.current) {
      if (!valid.has(id)) {marker.remove();vehicles.current.delete(id);cancelAnimationFrame(frames.current.get(id) ?? 0);frames.current.delete(id)}
    }
    for (const trip of data.trips) {
      const ping = live[trip.id]
      const lat = ping?.lat ?? trip.lastLat
      const lng = ping?.lng ?? trip.lastLng
      if (lat === null || lng === null) continue
      const marker = vehicles.current.get(trip.id)
      if (!marker) {
        const tip = document.createElement('span')
        tip.textContent = trip.vehicle.registration
        vehicles.current.set(trip.id, L.marker([lat,lng], {icon:L.divIcon({className:'vehicle-marker',html:'<span class="map-marker live" aria-hidden="true"></span>',iconSize:[18,18]})}).bindTooltip(tip).addTo(current))
      } else {
        cancelAnimationFrame(frames.current.get(trip.id) ?? 0)
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) {marker.setLatLng([lat,lng]);continue}
        const start = performance.now()
        const from = marker.getLatLng()
        const animate = (time: number) => {
          const t = Math.min(1,(time-start)/700)
          marker.setLatLng([from.lat+(lat-from.lat)*t,from.lng+(lng-from.lng)*t])
          if (t < 1) frames.current.set(trip.id,requestAnimationFrame(animate))
          else frames.current.delete(trip.id)
        }
        frames.current.set(trip.id,requestAnimationFrame(animate))
      }
    }
  }, [data,live])
  return <div className="map" ref={element} aria-label="Map of virtual pickup hubs, factory gates and active routes"/>
}
