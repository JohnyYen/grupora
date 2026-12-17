"use client";

import Link from "next/link";

import { Button, Card, ErrorBox, Modal } from "@/components/ui";

function GuideSteps() {
  return (
    <ol className="onboarding-steps">
      <li className="onboarding-step">
        <span className="onboarding-step-index" aria-hidden>
          1
        </span>
        <div>
          <strong>Register your groups</strong>
          <p className="muted">
            Add every Facebook group or page you publish to in{" "}
            <Link href="/groups">Groups</Link>. Only active destinations can be picked
            when you build a campaign.
          </p>
        </div>
      </li>
      <li className="onboarding-step">
        <span className="onboarding-step-index" aria-hidden>
          2
        </span>
        <div>
          <strong>Write and approve a post</strong>
          <p className="muted">
            Draft the text and media in <Link href="/posts">Posts</Link>, then set the
            post status to <strong>Ready</strong>. Scheduling takes an immutable
            snapshot, so approve the content before you schedule it.
          </p>
        </div>
      </li>
      <li className="onboarding-step">
        <span className="onboarding-step-index" aria-hidden>
          3
        </span>
        <div>
          <strong>Create the campaign</strong>
          <p className="muted">
            Click <strong>New campaign</strong>: pick the approved post, select one or
            more destination groups, and choose the date, time and timezone. Every
            destination is scheduled independently.
          </p>
        </div>
      </li>
      <li className="onboarding-step">
        <span className="onboarding-step-index" aria-hidden>
          4
        </span>
        <div>
          <strong>What happens next</strong>
          <p className="muted">
            At the scheduled time the scheduler queues each destination. Groups run
            through manual assist: Grupora prepares the package, you publish it
            yourself and mark the outcome. Pages connected with the official API can
            publish automatically. Track every target in{" "}
            <Link href="/executions">Executions</Link>.
          </p>
        </div>
      </li>
    </ol>
  );
}

export function CampaignOnboardingCard({
  error,
  onDismiss,
  onCreate,
}: {
  error?: string | null;
  onDismiss: () => void;
  onCreate: () => void;
}) {
  return (
    <Card className="onboarding-card">
      <div className="onboarding-head">
        <div>
          <h2>Getting started with campaigns</h2>
          <p className="muted">
            From an empty workspace to your first scheduled post, in four steps.
          </p>
        </div>
        <button className="icon-button" onClick={onDismiss} aria-label="Dismiss guide">
          ✕
        </button>
      </div>
      {error ? <ErrorBox message={error} /> : null}
      <GuideSteps />
      <div className="onboarding-foot">
        <Button variant="ghost" small onClick={onDismiss}>
          Dismiss
        </Button>
        <Button small onClick={onCreate}>
          Create a campaign
        </Button>
      </div>
    </Card>
  );
}

export function CampaignOnboardingModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: () => void;
}) {
  return (
    <Modal
      open={open}
      title="How campaigns work"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={onCreate}>Create a campaign</Button>
        </>
      }
    >
      <GuideSteps />
    </Modal>
  );
}
