// Same heading style as Manage Subjects.
export const PageHeader = ({ title, description }: { title: string; description: string }) => (
  <div className="mb-8 text-center">
    <h1 className="text-4xl font-semibold tracking-tight text-gray-900 sm:text-5xl">{title}</h1>
    <p className="mt-3 text-base text-gray-600">{description}</p>
  </div>
);
