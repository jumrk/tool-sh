using System.Windows.Forms;
using SlotIntel.Windows.Overlay;

namespace SlotIntel.Windows;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        var serverUrl = "http://127.0.0.1:3456";
        for (var i = 0; i < args.Length - 1; i++)
        {
            if (string.Equals(args[i], "--server", StringComparison.OrdinalIgnoreCase))
            {
                serverUrl = args[i + 1];
            }
        }

        Application.Run(new ControlForm(serverUrl));
    }
}
