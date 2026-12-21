import EmailAuthPage from '../account/EmailAuthPage';

export default function SignupPage({ searchParams }: PageProps<'/signup'>) {
  return <EmailAuthPage mode="signup" searchParams={searchParams} />;
}
