import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Tower } from "./Tower";
import { tower } from "./geometry";

export function Hero() {
  const facts = useMemo(() => tower(false).facts, []);
  return (
    <section className="hero">
      <div className="hero-words">
        <h1>Design the system. The code follows.</h1>
        <p>Describe an app in a sentence. Systemwright works out its parts, data, API and flows, checks them for mistakes, and writes a project that does what the design says.</p>
        <div className="hero-go">
          <Link to="/app/new" className="btn btn-primary btn-lg">Start designing</Link>
          <Link to="/demo/slotwise" className="btn btn-secondary btn-lg">Explore a demo</Link>
        </div>
        <p className="hero-facts">
          The booking app on this page has {facts.parts} parts, {facts.modules} modules, {facts.files} files and {facts.tests} tests. The engine worked them out in your browser just now, in {Math.max(1, Math.round(facts.took))} ms.
        </p>
      </div>
      <Tower />
    </section>
  );
}
