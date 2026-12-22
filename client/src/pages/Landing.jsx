import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { blueprintStats } from "@inframind/engine";
import { DEMOS } from "@inframind/engine/demos";
import { SystemDrawing } from "../components/Bench";
import { IdeaBar } from "../components/IdeaBar";
import { Reveal } from "../components/Motion";
import { Hero } from "./landing/Hero";
import { Story } from "./landing/Story";
import { Replay } from "./landing/Replay";
import { Change } from "./landing/Change";
import { Flows } from "./landing/Flows";
import { Checks } from "./landing/Checks";

export default function Landing() {
  return (
    <main className="landing">
      <Hero />
      <Story />
      <Replay />
      <Change />
      <Flows />
      <Demos />
      <Checks />
      <Closing />
    </main>
  );
}

function Demos() {
  return (
    <section className="demos" id="demos">
      <div className="container">
        <div className="section-head">
          <h2 className="display">Four finished ones to poke at</h2>
          <p>Complete blueprints that open straight away. No account needed.</p>
        </div>
        <ul className="demo-rows">
          {DEMOS.map(d => {
            const s = blueprintStats(d.blueprint);
            return (
              <Reveal as="li" key={d.slug}>
                <Link to={`/demo/${d.slug}`}>
                  <span className="demo-words">
                    <strong className="display">{d.blueprint.project.name}</strong>
                    <span>{d.tagline}</span>
                    <span>
                      {s.components} parts, {s.collections} collections, {s.endpoints} API requests
                    </span>
                  </span>
                  <span className="demo-picture bench-surface">
                    <SystemDrawing bp={d.blueprint} thumbnail />
                  </span>
                </Link>
              </Reveal>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function Closing() {
  const nav = useNavigate();
  const [idea, setIdea] = useState("");
  return (
    <section className="closing">
      <div className="container">
        <h2 className="display">What are you building?</h2>
        <IdeaBar
          id="closing-idea"
          label="What are you building?"
          value={idea}
          onChange={setIdea}
          placeholder="A booking app for dog groomers"
          action="Start designing"
          onSubmit={text => nav(text ? `/app/new?idea=${encodeURIComponent(text)}` : "/app/new")}
        />
        <p>You will be asked to sign in first. Your idea comes with you.</p>
      </div>
    </section>
  );
}
