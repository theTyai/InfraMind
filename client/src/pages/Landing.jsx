import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { IdeaBar } from "../components/IdeaBar";
import { Hero } from "./landing/Hero";
import { Idea } from "./landing/Idea";
import { Explore } from "./landing/Explore";
import { Zoom } from "./landing/Zoom";
import { Impact } from "./landing/Impact";
import { Build } from "./landing/Build";
import { Demos } from "./landing/Demos";

export default function Landing() {
  return (
    <main className="landing">
      <Hero />
      <Idea />
      <Explore />
      <Zoom />
      <Impact />
      <Build />
      <Demos />
      <Closing />
    </main>
  );
}

function Closing() {
  const nav = useNavigate();
  const [idea, setIdea] = useState("");
  return (
    <section className="closing">
      <div className="container">
        <h2>What are you building?</h2>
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
