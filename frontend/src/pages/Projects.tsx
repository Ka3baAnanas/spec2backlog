import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { api, type Project } from "../api/client";
import { Card } from "../components/Card";
import { Chip } from "../components/Chip";
import { Dropzone } from "../components/Dropzone";
import { ArrowRight, Folder, ListChecks, ShieldCheck, Sparkles, UploadCloud } from "../components/Icons";
import { ProjectCardSkeleton } from "../components/Skeleton";
import { useToast } from "../components/Toast";
import { errorMessage } from "../lib/errors";
import { staggerContainer, staggerItem } from "../lib/motion";
import { projectStatusMeta } from "../lib/status";

const STEPS = ["Document", "Structure", "Context", "Generation", "Backlog"];

function stageForStatus(status: string): { title: string; description: string } {
  switch (status) {
    case "uploaded":
      return {
        title: "Read specification",
        description: "Your file has been received and is being read.",
      };
    case "parsed":
      return {
        title: "Prepare document structure",
        description: "Text is extracted; headings and related sections are being organized.",
      };
    case "structured":
      return {
        title: "Prepare project context",
        description: "The document structure is ready; context links are being prepared.",
      };
    case "linked":
    case "awaiting_context_approval":
      return {
        title: "Approve project context",
        description: "Review the linked sections and approve context to start generation.",
      };
    case "generating":
      return {
        title: "Generate backlog",
        description: "Requirements are being turned into user stories and test cases.",
      };
    case "generated":
    case "in_review":
      return {
        title: "Review generated backlog",
        description: "Check the proposed stories and tests, then approve the backlog.",
      };
    case "approved":
      return {
        title: "Backlog approved",
        description: "Your reviewed backlog is ready to export.",
      };
    case "exported":
      return {
        title: "Backlog exported",
        description: "Your approved backlog has been exported.",
      };
    case "failed":
      return {
        title: "Project needs attention",
        description: "Open the project to see the error and retry the failed step.",
      };
    default:
      return {
        title: "Continue project",
        description: "Open the project to see its current status and next step.",
      };
  }
}

function stepForStatus(status: string): number {
  switch (status) {
    case "uploaded":
    case "parsed":
      return 1;
    case "structured":
      return 2;
    case "linked":
    case "awaiting_context_approval":
      return 3;
    case "generating":
      return 4;
    case "generated":
    case "in_review":
    case "approved":
    case "exported":
      return 5;
    default:
      return 0;
  }
}

function ProjectCard({ project }: { project: Project }) {
  const reduced = useReducedMotion();
  const status = projectStatusMeta(project.status);
  const step = stepForStatus(project.status);
  const percent = step === 0 ? 0 : Math.round((step / STEPS.length) * 100);
  const stage = stageForStatus(project.status);
  const found = project.checklist?.found?.length ?? 0;
  const total = found + (project.checklist?.missing?.length ?? 0);
  const contextStatus = project.context_approved
    ? "Context approved"
    : step === 3
      ? "Context approval needed"
      : "Context review not started";

  return (
    <motion.div variants={staggerItem}>
      <Link to={`/p/${project.id}`} className="card card--interactive project-card">
        <div className="project-card__top">
          <span className="project-card__mark" aria-hidden="true">
            <Folder size={17} />
          </span>
          <Chip tone={status.tone} dot>
            {status.label}
          </Chip>
        </div>

        <div className="project-card__title" title={project.name}>
          {project.name}
        </div>

        <div className="project-card__stage">
          <div className="project-card__progress-head">
            <span className="project-card__progress-label">Current step</span>
            <span className="project-card__step-count">
              {step === 0 ? "Action needed" : `Step ${step} of ${STEPS.length}`}
            </span>
          </div>
          <strong className="project-card__stage-title">{stage.title}</strong>
          <p className="project-card__stage-description">{stage.description}</p>
          <div
            className="mini-progress project-card__progress"
            role="progressbar"
            aria-label="Project workflow steps completed"
            aria-valuemin={0}
            aria-valuemax={STEPS.length}
            aria-valuenow={step}
            aria-valuetext={
              step === 0 ? "Needs attention" : `Step ${step} of ${STEPS.length}: ${STEPS[step - 1]}`
            }
          >
            <motion.div
              className="mini-progress__fill"
              initial={{ width: 0 }}
              animate={{ width: `${percent}%` }}
              transition={{ duration: reduced ? 0 : 0.6, ease: [0.22, 1, 0.36, 1], delay: 0.08 }}
            />
          </div>
        </div>

        <div className="project-card__checklist">
          <ListChecks size={15} />
          <span>
            {total
              ? `${found} of ${total} expected sections found`
              : "Document checks pending"}
          </span>
        </div>

        <div className="project-card__meta">
          <span>{contextStatus}</span>
          <span className="project-card__link">
            View project <ArrowRight size={13} />
          </span>
        </div>
      </Link>
    </motion.div>
  );
}

export default function Projects() {
  const { canManage, previewRole, user } = useAuth();
  const reduced = useReducedMotion();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [projectName, setProjectName] = useState("");

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["projects"],
    queryFn: api.projects,
  });

  const upload = useMutation({
    mutationFn: (file: File) => {
      const fallback = file.name.replace(/\.[^.]+$/, "");
      return api.upload(projectName.trim() || fallback, file);
    },
    onSuccess: (project) => {
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast({
        tone: "success",
        title: "Specification prepared",
        message: "The document is parsed, structured and linked. Review the context next.",
      });
      setProjectName("");
      navigate(`/p/${project.id}`);
    },
    onError: (uploadError) => {
      toast({ tone: "error", title: "Upload failed", message: errorMessage(uploadError) });
    },
  });

  const projects = data ?? [];
  const stats = useMemo(() => {
    const inProgress = projects.filter((project) =>
      ["parsed", "structured", "linked", "awaiting_context_approval", "generating"].includes(project.status),
    ).length;
    const ready = projects.filter((project) => ["approved", "exported"].includes(project.status)).length;
    return { inProgress, ready };
  }, [projects]);

  const handleFile = (file: File) => {
    if (!canManage) return;
    if (!/\.(docx|pdf)$/i.test(file.name)) {
      toast({
        tone: "error",
        title: "Unsupported file",
        message: "Please choose a Word (.docx) or PDF document.",
      });
      return;
    }
    upload.mutate(file);
  };

  return (
    <div className="page page--home">
      <section className="hero hero--compact">
        {!reduced && (
          <motion.div
            className="hero__sweep"
            aria-hidden="true"
            initial={{ x: "-70%" }}
            animate={{ x: "220%" }}
            transition={{ duration: 9, repeat: Infinity, repeatDelay: 4, ease: "easeInOut" }}
          />
        )}
        <div className="container hero-inner">
          <div className="hero__eyebrow">
            <span aria-hidden="true" />
            EY Cortex AI · Business analysis
          </div>
          <h1>
            From specification to <span className="accent">validated backlog</span>
          </h1>
          <p className="hero__lede">
            Upload a functional specification. We prepare the document, expose the structure and
            links, then wait for your context approval before generating a traceable backlog.
          </p>
          <div className="hero__meta">
            <span className="hero__meta-item">
              <Sparkles size={14} /> 5 calm steps
            </span>
            <span className="hero__meta-item">
              <ShieldCheck size={14} /> 2 human checkpoints
            </span>
            <span className="hero__meta-item">
              <ListChecks size={14} /> Every item traced to its source
            </span>
          </div>
        </div>
      </section>

      <div className="container">
        {!canManage && (
          <div className="role-notice" role="status">
            <ShieldCheck size={17} />
            <span>
              {user?.role === "product_owner"
                ? `Previewing as ${previewRole === "developer" ? "Developer" : "Product Owner"} with read-only controls.`
                : "Developer access is read-only. You can open projects assigned to your account."}
            </span>
          </div>
        )}
        <div className="upload-wrap">
          <Card className="upload-card" pad={false}>
            <Dropzone
              onFile={handleFile}
              busy={upload.isPending}
              disabled={!canManage || upload.isPending}
              busyLabel="Parsing, structuring and linking the specification…"
              title={canManage ? undefined : "Project creation is limited to Product Owners"}
              hint={canManage ? undefined : "Assigned projects are listed below"}
            />
            <div className="upload-card__side">
              <div>
                <div className="eyebrow" style={{ marginBottom: 8 }}>
                  <span className="eyebrow__dot" aria-hidden="true" />
                  New analysis
                </div>
                <h2>{canManage ? "Drop a specification to begin" : "Projects assigned to you"}</h2>
                <p style={{ marginTop: 8 }}>
                  {canManage
                    ? "Steps 1–3 run automatically. You approve the context before anything is generated."
                    : "A Product Owner chooses which project backlogs you can view."}
                </p>
              </div>

              <div className="field">
                <label htmlFor="project-name">Project name (optional)</label>
                <input
                  id="project-name"
                  className="input"
                  value={projectName}
                  onChange={(event) => setProjectName(event.target.value)}
                  placeholder="e.g. Payments, SEPA transfer"
                  maxLength={120}
                  disabled={!canManage || upload.isPending}
                />
              </div>

              <div className="upload-card__foot">
                <ShieldCheck size={14} />
                Offline demo when no provider key is configured
              </div>
            </div>
          </Card>
        </div>

        <section className="projects-section" id="projects">
          <div className="section-head">
            <div>
              <h2 className="section-title">Projects</h2>
              <p>
                {projects.length} specification{projects.length === 1 ? "" : "s"} ·{" "}
                {stats.inProgress} in progress · {stats.ready} ready
              </p>
            </div>
            <Chip tone="outline">{projects.length} total</Chip>
          </div>

          {isLoading ? (
            <div className="project-grid" aria-busy="true" aria-label="Loading projects">
              <ProjectCardSkeleton />
              <ProjectCardSkeleton />
              <ProjectCardSkeleton />
            </div>
          ) : isError ? (
            <div className="projects-empty">
              <strong>Could not load projects</strong>
              <span>{errorMessage(error)}</span>
            </div>
          ) : projects.length === 0 ? (
            <div className="projects-empty">
              <UploadCloud size={26} />
              <strong>No projects yet</strong>
              <span>Drop a specification above to create the first analysis.</span>
            </div>
          ) : (
            <motion.div
              className="project-grid"
              variants={staggerContainer}
              initial="hidden"
              animate="show"
            >
              {projects.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </motion.div>
          )}
        </section>
      </div>
    </div>
  );
}
