'use client'
export default function ErrorPage({reset}: {reset: () => void}) {
  return <section className="panel stack"><h1>Could not load this page</h1><button onClick={reset}>Try again</button></section>
}
